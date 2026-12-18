import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'citty';
import type { ArgsDef, CommandContext } from 'citty';
import { argsBeforeEnd } from './commands.ts';

/** The option that turns off every question, for a command that can ask one. */
export const noInput = {
  'no-input': {
    type: 'boolean',
    description:
      'Do not ask a question, also in a terminal. If the command needs an answer, it fails at once and names the option to give.',
  },
} as const;

/**
 * Whether a command line turns off questions. The parser reads `--no-input` as `input: false`,
 * so the code reads the command line itself for it.
 */
export const asksNoInput = (rawArgs: readonly string[]) =>
  argsBeforeEnd(rawArgs).includes('--no-input');

/**
 * The context of a command, with `--no-input` read as the option `no-input`. The parser reads it as
 * `input: false` too, which would give a command's own `input` a value that nobody gave.
 */
export function withNoInput(context: CommandContext, args: ArgsDef): CommandContext {
  if (!asksNoInput(context.rawArgs)) {
    return context;
  }
  const end = argsBeforeEnd(context.rawArgs).length;
  const rawArgs = context.rawArgs.filter((arg, at) => at >= end || arg !== '--no-input');
  return { ...context, args: Object.assign(parseArgs(rawArgs, args), { 'no-input': true }) };
}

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

/** What a command that asks a yes or no question gives to it: its `--yes`, and its command line. */
export interface Asking {
  args: Readonly<Record<string, unknown>>;
  rawArgs: readonly string[];
}

/** Why a command cannot ask its question, or none when it can. */
function cannotAsk(rawArgs: readonly string[]): string | undefined {
  if (asksNoInput(rawArgs)) {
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
export async function goAhead(question: string, { args, rawArgs }: Asking): Promise<void> {
  if (args.yes === true) {
    return;
  }
  const why = cannotAsk(rawArgs);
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
 * only the command's output. Ctrl+D, which closes the input before an answer, is no.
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
