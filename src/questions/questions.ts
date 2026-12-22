import { createInterface } from 'node:readline/promises';
import type { Interface } from 'node:readline/promises';

/** The option that turns off every question, for a command that can ask one. */
export const noInput = {
  'no-input': {
    type: 'boolean',
    description:
      'Do not ask a question, also in a terminal. If the command needs an answer, it fails at once and names the option to give.',
  },
} as const;

/**
 * The option that agrees to each yes or no question of a command, for a command that asks one. It
 * answers no question that takes a value.
 */
export const yes = {
  yes: {
    type: 'boolean',
    description:
      'Agree to each yes or no question, with no question. Use it in a script, or when an agent runs the command. It answers no question that takes a value.',
  },
} as const;

/** A yes or no question that got no yes, so the command changed nothing. Its exit code is 1. */
export class NoYesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NoYesError';
  }
}

/**
 * A question that the person stopped with Ctrl+C. The command stops there, before it changes
 * anything. Its exit code is 1.
 */
export class StoppedError extends Error {
  constructor() {
    super('Nothing changed, because Ctrl+C stopped the command at its question.');
    this.name = 'StoppedError';
  }
}

/** The input of a command that asks a yes or no question: its `--yes` and its `--no-input`. */
export interface Asking {
  yes?: boolean | undefined;
  'no-input'?: boolean | undefined;
}

/** Why a command cannot ask its question, or none when it can. */
function cannotAsk(input: Asking): string | undefined {
  if (input['no-input'] === true) {
    return '--no-input turns off the question';
  }
  if (!process.stdin.isTTY || !process.stderr.isTTY) {
    return 'there is no terminal for the question';
  }
  return undefined;
}

/**
 * Goes on only on a yes to `question`. `--yes` agrees with no question. Otherwise the person
 * answers at the terminal. With `--no-input`, or with no terminal, nobody can answer, and that is
 * no. On a no, it throws a {@link NoYesError}, which says that nothing changed and how to go ahead.
 * So the command calls it before it changes anything.
 */
export async function goAhead(question: string, input: Asking): Promise<void> {
  if (input.yes === true) {
    return;
  }
  const why = cannotAsk(input);
  if (why === undefined && (await askedYes(`${question} [y/N] `))) {
    return;
  }
  throw new NoYesError(
    why === undefined
      ? 'Nothing changed, because the answer was no. To go ahead, run the command again and answer yes, or give --yes.'
      : `Nothing changed, because ${why}. To go ahead, run the command again with --yes.`,
  );
}

/**
 * The person's yes to `question`. The question goes to stderr at the terminal, so that stdout keeps
 * only the command's output. Ctrl+D and Ctrl+C, which close the input before an answer, are no.
 */
export async function askedYes(question: string): Promise<boolean> {
  const terminal = createInterface({ input: process.stdin, output: process.stderr });
  try {
    return /^y(es)?$/i.test((await terminal.question(question)).trim());
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      return false;
    }
    throw error;
  } finally {
    terminal.close();
  }
}

/**
 * The lines that the person types at the terminal, read one after another through one reader for a
 * command run. So an answer typed ahead waits for the question that it answers.
 */
export interface Answers {
  /**
   * Asks the question on stderr, and gives the next line, or none once Ctrl+D closed the input.
   *
   * @throws {@link StoppedError} Once the person pressed Ctrl+C.
   */
  next(question: string): Promise<string | undefined>;
  /** Stops the reader, so that the command can end. */
  close(): void;
}

/** The reader of the terminal's lines, whether its input closed, and whether Ctrl+C closed it. */
interface Reader {
  terminal: Interface;
  lines: AsyncIterator<string>;
  closed: boolean;
  stopped: boolean;
}

/** A reader of the terminal's lines, which asks on stderr. */
function readerOfTerminal(): Reader {
  const terminal = createInterface({ input: process.stdin, output: process.stderr });
  const reader: Reader = {
    terminal,
    lines: terminal[Symbol.asyncIterator](),
    closed: false,
    stopped: false,
  };
  terminal.once('close', () => void (reader.closed = true));
  terminal.once('SIGINT', () => {
    reader.stopped = true;
    terminal.close();
  });
  return reader;
}

/**
 * The next line that the reader reads after the question, or none once its input closed and gave
 * each line. A line typed before the input closed still answers, though no prompt can show. After
 * Ctrl+C no line answers, and it throws a {@link StoppedError}.
 */
async function nextLine(reader: Reader, question: string): Promise<string | undefined> {
  if (!reader.closed) {
    reader.terminal.setPrompt(question);
    reader.terminal.prompt();
  }
  const line = await reader.lines.next();
  if (reader.stopped) {
    throw new StoppedError();
  }
  return line.done === true ? undefined : line.value;
}

/**
 * The answers that the person types at the terminal, for one command run. The reader opens at the
 * first question, so a run that asks nothing reads nothing. The command closes the answers when it
 * has asked its last question.
 */
export function terminalAnswers(): Answers {
  let reader: Reader | undefined;
  return {
    next: (question: string) => nextLine((reader ??= readerOfTerminal()), question),
    close: () => reader?.terminal.close(),
  };
}

/** The options of a question of a choice: two or more, each a short label. */
export type Choices = readonly [string, string, ...string[]];

/**
 * The option that the person picks of `options`, by its place in them, from 0. The question goes
 * to stderr at the terminal, with each option after its number, from 1. The person answers with a
 * number. An answer that names no option asks again. An empty answer, and Ctrl+D, pick the last
 * option, so that option is the one that changes nothing, such as "Leave it". Ctrl+C picks no
 * option and stops the command, so the command asks before it changes anything. With `--no-input`,
 * or with no terminal, nobody can answer, so it asks nothing and picks the last option.
 *
 * @param question - The question, which the options answer.
 * @param options - The options, two or more. The last one changes nothing.
 * @param input - The command's input, with its `--no-input`.
 * @param answers - The answers of the command run, as `terminalAnswers` reads them.
 * @returns The place of the option in `options`.
 * @throws {@link StoppedError} When the person presses Ctrl+C.
 */
export async function askedChoice(
  question: string,
  options: Choices,
  input: Pick<Asking, 'no-input'>,
  answers: Answers,
): Promise<number> {
  const last = options.length - 1;
  if (cannotAsk(input) !== undefined) {
    return last;
  }
  const listed = options.map((option, at) => `  ${at + 1}. ${option}`).join('\n');
  for (;;) {
    const answer = (await answers.next(`${question}\n${listed}\n[1-${last + 1}] `))?.trim() ?? '';
    if (answer === '') {
      return last;
    }
    const picked = Number(answer);
    if (Number.isInteger(picked) && picked >= 1 && picked <= options.length) {
      return picked - 1;
    }
  }
}
