import { stripVTControlCharacters } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { inheritedNames, pinNote, pins } from '../test/notes-tool.ts';
import { defineCommand } from './commands.ts';
import { EXIT } from './exit-codes.ts';
import { toolHelp } from './help.ts';
import { listed } from './input.ts';
import type { InputCommand } from './input.ts';
import { runCommandLine } from './run.ts';
import type { Tool } from './tool.ts';

afterEach(() => {
  pins.length = 0;
});

/** What `pin-note` with these arguments wrote on stderr, and the exit code its run gave back. */
async function ran(...rawArgs: string[]) {
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    const exit = await runCommandLine(pinNote, rawArgs);
    const stderr = err.mock.calls.map(([chunk]) => String(chunk)).join('');
    return { stderr, exit };
  } finally {
    err.mockRestore();
  }
}

const hint = 'Run pin-note --help to see its arguments and options.\n';

describe('a command with the schema of its input', () => {
  it('has (required) in its help for what the schema requires, and for nothing else', async () => {
    const help = stripVTControlCharacters(await toolHelp(pinNote, process.stdout));
    expect(help).toContain('Usage: pin-note --title <title> --count <count> [options]\n');
    expect(help).toContain('\n  --title <title>  (required)\n      The title of the note.\n');
    expect(help).toContain('\n  --count <count>  (required)\n');
    expect(help).toContain('\n  --colour <colour>\n      The colour of the pin.\n');
    expect(help).toContain('\n  --quiet\n      Print nothing.\n');
  });

  it('runs with what its schema takes', async () => {
    expect(await ran('--title', 'Plans', '--count', '2', '--colour', 'red')).toEqual({
      stderr: '',
      exit: EXIT.done,
    });
    expect(pins).toEqual([{ title: 'Plans', count: 2, colour: 'red', place: undefined }]);
  });

  it('gives its run the input as the schema parses it', async () => {
    expect(await ran('--title', 'Plans', '--count', '2')).toEqual({ stderr: '', exit: EXIT.done });
    expect(pins).toStrictEqual([{ title: 'Plans', count: 2, colour: 'red', place: undefined }]);
  });

  it('reaches its run with values left out, and names each one that the schema requires', async () => {
    expect(await ran()).toEqual({
      stderr:
        'pin-note needs --title and --count.\n\n' +
        '  --title  The title of the note.\n  --count  How many to pin.\n\n' +
        hint,
      exit: EXIT.usage,
    });
    expect(pins).toEqual([]);
  });

  it('names a value left out inside an option by its whole path, as one that it needs', async () => {
    expect(await ran('--count', '1', '--place', '{}')).toEqual({
      stderr:
        'pin-note needs --title and shelf in --place.\n\n' +
        '  --title  The title of the note.\n  --place  Where it goes, as JSON.\n\n' +
        hint,
      exit: EXIT.usage,
    });
    expect(pins).toEqual([]);
  });

  it('names each value that the schema refuses, and what it takes', async () => {
    const { stderr, exit } = await ran(
      '--title',
      'none',
      '--count',
      'two',
      '--colour',
      'green',
      '--place',
      '{"shelf":1}',
    );
    expect(stderr.split('\n')[0]).toBe(
      '--count takes a number, not two. --colour takes red or blue, not green. ' +
        'shelf in --place takes a string, not 1.',
    );
    expect(exit).toBe(EXIT.usage);
    expect((await ran('--title', 'none', '--count', '0')).stderr.split('\n')[0]).toBe(
      '--count is wrong: Too small: expected number to be >=1. the input is wrong: A note needs a title.',
    );
    expect((await ran('--title', 'Plans', '--count', '1', '--colour', 'rde')).stderr).toMatch(
      /^--colour takes red or blue, not rde\. The nearest value is red\.\n/,
    );
    expect((await ran('--title', 'Plans', '--count', '1', '--colour', '')).stderr).toMatch(
      /^--colour takes red or blue, not ""\./,
    );
    const place = await ran('--title', 'Plans', '--count', '1', '--place', '"top"');
    expect(place.stderr.split('\n')[0]).toBe('--place takes an object, not top.');
    expect(pins).toEqual([]);
  });
});

describe('a command whose options are named after names that every object inherits', () => {
  // A computed key keeps __proto__ an own key, as the other names are.
  const markArgs = {
    title: { type: 'string', description: 'The title.' },
    toString: { type: 'boolean', description: 'The toString option.' },
    constructor: { type: 'boolean', description: 'The constructor option.' },
    ['__proto__']: { type: 'boolean', description: 'The __proto__ option.' },
    hasOwnProperty: { type: 'boolean', description: 'The hasOwnProperty option.' },
  } as const;
  const mark: InputCommand<typeof markArgs> = {
    ...defineCommand({ args: markArgs, run() {} }),
    input: z.object({ title: z.string() }),
  };
  const tool: Tool = {
    name: 'mark',
    description: 'Mark a note.',
    groups: [],
    command: mark,
    examples: {},
    errors: [],
  };

  it('requires none of them, when its schema leaves them out', async () => {
    const help = stripVTControlCharacters(await toolHelp(tool, process.stdout));
    expect(help).toContain('Usage: mark --title <title> [options]\n');
    for (const name of inheritedNames) {
      expect(help).toContain(`\n  --${name}\n      The ${name} option.\n`);
    }
    expect(await runCommandLine(tool, ['--title', 'Plans'])).toBe(EXIT.done);
  });
});

describe('listed', () => {
  it('joins words with "and" or "or", as an error names them', () => {
    expect(listed(['--to'], 'disjunction')).toBe('--to');
    expect(listed(['--to', '--new'], 'disjunction')).toBe('--to or --new');
    expect(listed(['a', 'b', 'c'], 'conjunction')).toBe('a, b, and c');
  });
});
