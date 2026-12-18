import { parseArgs } from 'citty';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

const readline = vi.hoisted(() => ({
  question: vi.fn<(question: string) => Promise<string>>(),
  close: vi.fn<() => void>(),
  output: undefined as unknown,
}));

vi.mock('node:readline/promises', () => ({
  createInterface: ({ output }: { output: unknown }) => {
    readline.output = output;
    return { question: readline.question, close: readline.close };
  },
}));

const { askedYes, asksNoInput, goAhead, noInput, NoYesError, yes } = await import('./questions.ts');

/** The error Node's readline rejects a question with when Ctrl+D closes the input. */
const ctrlD = () => Object.assign(new Error('Aborted with Ctrl+D'), { name: 'AbortError' });

beforeEach(() => vi.clearAllMocks());

describe('a yes or no question at the terminal', () => {
  it('goes to stderr, and is yes only for y or yes', async () => {
    readline.question.mockResolvedValue(' Yes ');
    expect(await askedYes('Link it? [y/N] ')).toBe(true);
    expect(readline.question).toHaveBeenCalledWith('Link it? [y/N] ');
    expect(readline.output).toBe(process.stderr);
    readline.question.mockResolvedValue('');
    expect(await askedYes('Link it? [y/N] ')).toBe(false);
    expect(readline.close).toHaveBeenCalledTimes(2);
  });

  it('is no when Ctrl+D closes the input', async () => {
    readline.question.mockRejectedValue(ctrlD());
    expect(await askedYes('Write these? [y/N] ')).toBe(false);
    expect(readline.close).toHaveBeenCalledOnce();
  });

  it('stops on any other error', async () => {
    readline.question.mockRejectedValue(new Error('read EIO'));
    await expect(askedYes('Write these? [y/N] ')).rejects.toThrow('read EIO');
    expect(readline.close).toHaveBeenCalledOnce();
  });
});

describe('a command line with --no-input', () => {
  it('turns off questions', () => {
    expect(asksNoInput(['setup', '--no-input'])).toBe(true);
    expect(asksNoInput(['setup', '--yes'])).toBe(false);
  });

  it('asks its questions when --no-input comes after --, where nothing is an option', () => {
    expect(asksNoInput(['setup', '--', '--no-input'])).toBe(false);
    expect(asksNoInput(['setup', '--no-input', '--', 'x'])).toBe(true);
  });
});

/** Whether stdin and stderr are a terminal, as the test sets them. */
const tty = { stdin: process.stdin.isTTY, stderr: process.stderr.isTTY };

/** Makes stdin and stderr a terminal, or not. */
function atTerminal(stdin: boolean, stderr = stdin) {
  process.stdin.isTTY = stdin;
  process.stderr.isTTY = stderr;
}

/** Asks the question of a command that takes `--yes`, with `rawArgs` as the parser reads them. */
const ahead = (rawArgs: string[]) =>
  goAhead('Remove it?', { args: parseArgs(rawArgs, { ...noInput, ...yes }), rawArgs });

describe('a yes or no question that a command must have a yes to', () => {
  afterEach(() => atTerminal(tty.stdin, tty.stderr));

  it('goes ahead with --yes, and asks nothing, also in a terminal', async () => {
    atTerminal(true);
    await ahead(['--yes']);
    expect(readline.question).not.toHaveBeenCalled();
  });

  it('asks in a terminal, and goes ahead on a yes', async () => {
    atTerminal(true);
    readline.question.mockResolvedValue('y');
    await ahead([]);
    expect(readline.question).toHaveBeenCalledWith('Remove it? [y/N] ');
  });

  it('stops on a no, and says how to go ahead', async () => {
    atTerminal(true);
    readline.question.mockResolvedValue('n');
    const stopped = ahead([]);
    await expect(stopped).rejects.toBeInstanceOf(NoYesError);
    await expect(stopped).rejects.toThrow(
      'Nothing changed, because the answer was no. To go ahead, run the command again and answer yes, or give --yes.',
    );
  });

  it('stops with no question when stdin or stderr is not a terminal', async () => {
    const told =
      'Nothing changed, because there is no terminal for the question. To go ahead, run the command again with --yes.';
    atTerminal(false, true);
    await expect(ahead([])).rejects.toThrow(told);
    atTerminal(true, false);
    await expect(ahead(['--no-yes'])).rejects.toThrow(told);
    expect(readline.question).not.toHaveBeenCalled();
  });

  it('stops with no question with --no-input, also in a terminal', async () => {
    atTerminal(true);
    await expect(ahead(['--no-input'])).rejects.toThrow(
      'Nothing changed, because --no-input turns off the question. To go ahead, run the command again with --yes.',
    );
    expect(readline.question).not.toHaveBeenCalled();
  });
});
