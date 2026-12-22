import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { addNote, notes, pinNote, pins, steps } from '../../test/notes-tool.ts';
import { defineCommand } from '../commands/commands.ts';
import { EXIT } from '../exit-codes/exit-codes.ts';
import type { Tool } from '../tool/tool.ts';
import { runCommandLine, usageErrorOf } from './run.ts';

afterEach(() => {
  steps.length = 0;
  pins.length = 0;
});

/** What `tool` with these arguments wrote, and the exit code its run gave back. */
async function ran(rawArgs: string[], tool: Tool = notes) {
  const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const written = (spy: typeof out) => spy.mock.calls.map(([chunk]) => String(chunk)).join('');
  try {
    const exit = await runCommandLine(tool, rawArgs);
    return { stdout: written(out), stderr: written(err), exit };
  } finally {
    out.mockRestore();
    err.mockRestore();
  }
}

const readHelp = 'Run notes read --help to see its arguments and options.\n';

describe('an option with no value', () => {
  it('is a usage error, at the end of the command line and before --', async () => {
    const stderr =
      '--to needs a value.\n\n  --to  The tag.\n\n' +
      'Run notes tag set --help to see its arguments and options.\n';
    for (const end of [['--to'], ['--to', '--', 'Work']]) {
      expect(await ran(['tag', 'set', 'Plans', ...end])).toEqual({
        stdout: '',
        stderr,
        exit: EXIT.usage,
      });
    }
  });

  it('never takes the option after it as its value, and says how to give that value', async () => {
    const { stdout, stderr, exit } = await ran(['read', 'Plans', '--width', '--json']);
    expect({ stdout, exit }).toEqual({ stdout: '', exit: EXIT.usage });
    expect(JSON.parse(stderr)).toMatchObject({
      error: 'usage_error',
      message: '--width needs a value. If --json is its value, write --width=--json.',
      arguments: ['-w, --width'],
    });
    expect(await usageErrorOf(notes, ['read', 'Plans', '-w', '-w', '5'])).toBe(
      '--width needs a value. If -w is its value, write --width=-w.',
    );
  });

  it('is a usage error for an option with a list of values, and before any setup', async () => {
    expect((await ran(['Trips', '--kind'], addNote)).stderr).toMatch(/^--kind needs a value\.\n/);
    expect(steps).toEqual([]);
  });

  it('is a usage error for a command with the schema of its input', async () => {
    expect(await ran(['--count', '1', '--title'], pinNote)).toMatchObject({
      stderr: expect.stringMatching(/^--title needs a value\.\n/),
      exit: EXIT.usage,
    });
    expect(pins).toEqual([]);
  });

  it.each([
    [['--width', '-5']],
    [['--width', '-']],
    [['--width', '']],
    [['--width=']],
    [['--width=--json']],
    [['-w', '5']],
    [['-ww']],
    [['--', '--width']],
  ])('is not %j', async (words) => {
    const rawArgs = words[0] === '--' ? ['read', ...words] : ['read', 'Plans', ...words];
    expect(await usageErrorOf(notes, rawArgs)).toBeUndefined();
  });
});

/** A tool of one command that takes only options, and prints the words that it gets. */
const wordsTool = (takesMoreWords: boolean): Tool => ({
  name: 'words',
  description: 'Print words.',
  groups: [],
  command: defineCommand({
    args: { loud: { type: 'boolean', description: 'Print them loud.' } },
    takesMoreWords,
    run: ({ args }) => void process.stdout.write(args._.join(' ')),
  }),
  examples: {},
  errors: [],
});

describe('a word that no argument takes', () => {
  it('is a usage error that names each one', async () => {
    expect(await ran(['read', 'a', 'b', 'c'])).toEqual({
      stdout: '',
      stderr:
        'notes read takes only NOTE, so it does not take b and c. Leave out those words.\n\n' +
        `  NOTE  The name of the note.\n\n${readHelp}`,
      exit: EXIT.usage,
    });
    expect(await usageErrorOf(notes, ['tag', 'set', 'a', 'b', 'c', '--to', 'd'])).toBe(
      'notes tag set takes only NOTE and FOLDER, so it does not take c. Leave out that word.',
    );
    expect(await usageErrorOf(pinNote, ['Plans'])).toBe(
      'pin-note takes no argument, so it does not take Plans. Leave out that word.',
    );
  });

  it('is one that starts with - and is no option, such as a negative number', async () => {
    expect(await usageErrorOf(notes, ['read', 'Plans', '-5'])).toBe(
      'notes read takes only NOTE, so it does not take -5. Leave out that word.',
    );
  });

  it('is one after -- too', async () => {
    expect((await ran(['read', 'a', '--', '--json'])).stderr).toMatch(
      /^notes read takes only NOTE, so it does not take --json\./,
    );
  });

  it('comes after an option that the command does not have', async () => {
    expect(await usageErrorOf(notes, ['read', 'Plans', '--widht', '5'])).toBe(
      'notes read has no option --widht. The nearest option is --width.',
    );
  });

  it('goes to a command that takes more words than its arguments', async () => {
    expect(await ran(['a', '--loud', 'b', '--', '--c'], wordsTool(true))).toEqual({
      stdout: 'a b --c',
      stderr: '',
      exit: EXIT.done,
    });
    expect((await ran(['a'], wordsTool(false))).exit).toBe(EXIT.usage);
  });
});

describe('a -- before the name of a command', () => {
  it('leaves nothing after it as an option', async () => {
    expect((await ran(['--', 'read', '--json'])).stdout).toBe('Note --json\n');
    expect((await ran(['--', 'read', 'a', '--json'])).stderr).toMatch(
      /^notes read takes only NOTE, so it does not take --json\./,
    );
    expect(await usageErrorOf(notes, ['--', 'tag', 'set', 'a', '--to'])).toBe(
      'notes tag set needs --to.',
    );
  });

  it('has the name of the command as the first word after it', async () => {
    expect(await ran(['--', '--nope', 'read', 'Plans'])).toEqual({
      stdout: '',
      stderr: 'notes has no command --nope.\nRun notes --help to see its commands.\n',
      exit: EXIT.usage,
    });
    expect((await ran(['--'])).stderr).toMatch(/^notes needs a command\./);
  });
});

describe('--json with a value', () => {
  it.each([
    [['--json=true'], true],
    [['--json=false'], false],
    [['--json=false', '--json'], true],
    [['--json', '--json=false'], false],
    [['--json', '--no-json'], false],
    [['--', '--json=true'], false],
  ])('for %j, tells an error as JSON: %j', async (words, json) => {
    const { stderr, exit } = await ran(['reed', ...words]);
    expect(stderr.startsWith('{')).toBe(json);
    expect(exit).toBe(EXIT.usage);
  });
});
