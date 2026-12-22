import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { askedChoice, askedYes, StoppedError, terminalAnswers } from './questions.ts';
import type { Choices } from './questions.ts';

/** Whether stdin and stderr are a terminal, as the test sets them. */
const tty = { stdin: process.stdin.isTTY, stderr: process.stderr.isTTY };

/** How the process gives its stdin, which a test puts back after it gives a stream of its own. */
const STDIN = Object.getOwnPropertyDescriptor(process, 'stdin')!;

/** What a terminal sends for Ctrl+C. */
const CTRL_C = '\u0003';

/** A made-up tool's options, with the one that changes nothing last. */
const FIXES: Choices = ['Rename it', 'Replace it', 'Leave it'];

/** Stdin as a stream that the test writes the person's typing to, at a terminal. */
function typing(): PassThrough {
  const stdin = new PassThrough();
  Object.defineProperty(process, 'stdin', { value: stdin, configurable: true });
  vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  process.stdin.isTTY = true;
  process.stderr.isTTY = true;
  return stdin;
}

afterEach(() => {
  Object.defineProperty(process, 'stdin', STDIN);
  vi.restoreAllMocks();
  process.stdin.isTTY = tty.stdin;
  process.stderr.isTTY = tty.stderr;
});

describe('the answers of a command run', () => {
  it('keeps each answer typed ahead for the question that it answers', async () => {
    const stdin = typing();
    stdin.write('x\n3\n2\n');
    const answers = terminalAnswers();
    try {
      expect(await askedChoice('Which fix?', FIXES, {}, answers)).toBe(2);
      expect(await askedChoice('And this one?', FIXES, {}, answers)).toBe(1);
    } finally {
      answers.close();
    }
  });

  it('opens no reader where nothing asks, and closes', () => {
    const stdin = vi.spyOn(process, 'stdin', 'get');
    terminalAnswers().close();
    expect(stdin).not.toHaveBeenCalled();
  });

  it('gives each line typed before Ctrl+D closed the input', async () => {
    const stdin = typing();
    stdin.end('x\n2\n');
    const answers = terminalAnswers();
    try {
      expect(await answers.next('Which fix? ')).toBe('x');
      await new Promise((closed) => process.nextTick(closed));
      expect(await askedChoice('Which fix?', FIXES, {}, answers)).toBe(1);
    } finally {
      answers.close();
    }
  });

  it('gives none once Ctrl+D closes the input, which picks the last option', async () => {
    const stdin = typing();
    stdin.end();
    const answers = terminalAnswers();
    try {
      expect(await answers.next('Which fix? ')).toBeUndefined();
      expect(await askedChoice('Which fix?', FIXES, {}, answers)).toBe(2);
    } finally {
      answers.close();
    }
  });

  it.each([
    ['with no answer', CTRL_C],
    ['after an answer that names no option', `x\n${CTRL_C}`],
    ['after an answer typed ahead', `1\n${CTRL_C}`],
  ])('stops on Ctrl+C %s, and picks no option', async (_, typed) => {
    const stdin = typing();
    const answers = terminalAnswers();
    try {
      const picked = askedChoice('Which fix?', FIXES, {}, answers);
      stdin.write(typed);
      await expect(picked).rejects.toThrow(StoppedError);
      await expect(answers.next('And this one? ')).rejects.toThrow(
        'Nothing changed, because Ctrl+C stopped the command at its question.',
      );
    } finally {
      answers.close();
    }
  });
});

describe('a yes or no question', () => {
  it('is no on Ctrl+C', async () => {
    const stdin = typing();
    const agreed = askedYes('Link it? [y/N] ');
    stdin.write(CTRL_C);
    expect(await agreed).toBe(false);
  });
});
