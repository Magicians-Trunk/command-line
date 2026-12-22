import { PassThrough } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import { defineCommand } from '../commands/commands.ts';
import type { CommandDef } from 'citty';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { addNote, inheritedNames, notes, vault } from '../../test/notes-tool.ts';
import { resolve } from '../commands/commands.ts';
import { helpText, toolHelp } from './help.ts';
import { commandLine } from '../run/run.ts';
import type { Tool } from '../tool/tool.ts';

/** The help of one of `notes`' commands, without colour, a line each. */
const lines = async (command: CommandDef) =>
  stripVTControlCharacters(await helpText(notes, command, process.stdout)).split('\n');

/** The command of `notes` that `words` name, named as its command line names it. */
async function named(...words: string[]): Promise<CommandDef> {
  let found = commandLine(notes);
  for (const word of words) {
    found = await resolve((await resolve(found.subCommands))![word]!);
  }
  return found;
}

/** The help of a tool itself, without colour. */
const shownOf = async (tool: Tool) =>
  stripVTControlCharacters(await toolHelp(tool, process.stdout));

describe('the help of a tool', () => {
  it('lists its commands by their first sentences, in help groups, with its examples and exit codes', async () => {
    const help = await shownOf(notes);
    expect(help).toMatch(
      /^notes: Read and change notes\.\n\nUsage: notes <command> \[arguments\] \[options\]\n\nExamples:\n {2}Print the note Plans\.\n/,
    );
    expect(help).toContain('\nRead:\n  read  Print a note.\n\nChange:\n  tag  Change the tags');
    expect(help).toContain('  --version   Print the version of notes.\n');
    expect(help).toContain(
      '\nExit codes:\n  0  The command did all that you told it to do.\n' +
        '  1  The command failed, or a program that it starts is not there.\n',
    );
    expect(help).toMatch(
      /Run notes <command> --help to see the arguments and options of a command\.\nReport a bug: https:\/\/example\.test\/issues\n$/,
    );
  });

  it('leaves out the examples, the version and the bug address that the tool does not have', async () => {
    const help = await shownOf({
      name: 'other',
      description: 'D.',
      groups: [],
      examples: {},
      errors: [],
    });
    expect(help).toMatch(/^other: D\.\n/);
    expect(help).not.toContain('Examples:');
    expect(help).not.toContain('--version');
    expect(help).not.toContain('Report a bug');
    expect(help).toMatch(/Run other <command> --help .*\.\n$/);
  });

  it.each(inheritedNames)('gives no examples to a tool named %s', async (name) => {
    const help = await shownOf({ name, description: 'D.', groups: [], examples: {}, errors: [] });
    expect(help).toMatch(new RegExp(`^${name}: D\\.\\n`));
    expect(help).not.toContain('Examples:');
  });

  it('lists the commands of a command group by their whole names, in a help group that asks for it', async () => {
    const groups = vault.groups.map((group) => ({ ...group, wholeNames: true }));
    const help = await shownOf({ ...vault, groups });
    expect(help).toContain('\nSecrets:\n  secret read  Read a secret.\n\n');
    expect(help).toContain(
      '\n--all also lists secret quiet.\n--all also lists api: The API of the vault, passed through.\n',
    );
    const all = stripVTControlCharacters(
      await toolHelp({ ...vault, groups }, process.stdout, true),
    );
    expect(all).toContain('\nSecrets:\n  secret read   Read a secret.\n  secret quiet  \n\n');
    expect(all).toContain('\nPassed through:\n  api seal  \n');
  });
});

/** A stream that is a terminal, or is not one. */
const stream = (isTTY: boolean) => Object.assign(new PassThrough(), { isTTY });

describe('the headings of a help', () => {
  beforeEach(() => {
    vi.stubEnv('FORCE_COLOR', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('are bold only where the stream that the help goes to is a terminal', async () => {
    const read = await named('read');
    expect(await helpText(notes, read, stream(true))).toContain('\u001B[1mUsage:');
    expect(await toolHelp(notes, stream(true))).toContain('\u001B[1mUsage:');
    const toFile = `${await helpText(notes, read, stream(false))}${await toolHelp(notes, stream(false))}`;
    expect(toFile).toBe(stripVTControlCharacters(toFile));
  });

  it('are plain off a terminal even when FORCE_COLOR turns colour on', async () => {
    vi.stubEnv('FORCE_COLOR', '1');
    const toFile = await toolHelp(notes, stream(false));
    expect(toFile).toBe(stripVTControlCharacters(toFile));
    expect(await toolHelp(notes, stream(true))).toContain('\u001B[1mUsage:');
  });
});

describe('the help of a command', () => {
  it('is what it does, its usage, examples, arguments and options, and its exit codes', async () => {
    expect((await lines(await named('read'))).slice(0, 10)).toEqual([
      'notes read: Print a note.',
      '',
      'Usage: notes read <NOTE> [options]',
      '',
      'The command prints the text of the note.',
      '',
      'Examples:',
      '  Print the note Plans as JSON.',
      '    notes read Plans --json',
      '',
    ]);
    expect((await lines(await named('read'))).slice(10)).toEqual([
      'Arguments:',
      '  NOTE  (required)',
      '      The name of the note.',
      '',
      'Options:',
      '  --json',
      '      Print JSON.',
      '  -w, --width <columns>',
      '      The width.',
      '  -h, --help',
      '      Print this help.',
      '',
      'Exit codes: 0 done, 1 failed, 2 usage error, 3 not found, 4 permission denied, 5',
      'conflict, 6 difference found, 7 already there. Run notes --help to see what each',
      'one means.',
      '',
    ]);
  });

  it('marks an argument that it can run without, and an option that it cannot', async () => {
    const shown = await lines(await named('tag', 'set'));
    expect(shown).toContain('Usage: notes tag set <NOTE> [FOLDER] --to <to>');
    expect(shown).toContain('  --to <to>  (required)');
    expect(shown).toContain('  FOLDER');
  });

  it('lists the commands of a command group', async () => {
    const shown = await lines(await named('tag'));
    expect(shown).toContain('Usage: notes tag <command>');
    expect(shown).toContain('  set  Set a tag.');
    expect(shown.at(-2)).toBe(
      'Run notes tag <command> --help to see the arguments and options of a command.',
    );
  });

  it('names a command with no name as the tool, and leaves out what it does not say', async () => {
    const shown = await lines({ args: { quiet: { type: 'boolean' } }, run() {} });
    expect(shown.slice(0, 3)).toEqual(['notes: ', '', 'Usage: notes [options]']);
    expect(shown.indexOf('  --quiet') + 1).toBe(shown.indexOf('  -h, --help'));
  });

  it('lists a command with no description by its name alone, and a long sentence on more lines', async () => {
    const long = 'Prints a sentence that is too long for one line of the list of commands.';
    const group = defineCommand({
      meta: { name: 'group' },
      subCommands: {
        bare: defineCommand({}),
        longer: defineCommand({ meta: { description: long } }),
      },
    });
    expect(await lines(group)).toEqual(
      expect.arrayContaining([
        '  bare    ',
        '  longer  Prints a sentence that is too long for one line of the list of',
        '          commands.',
      ]),
    );
  });
});

describe('the help of a tool that is one command', () => {
  it('ends with its version, its exit codes and where to report a bug, when it has them', async () => {
    const tool: Tool = { ...addNote, bugs: 'https://example.test/issues', tellVersion: () => {} };
    const help = stripVTControlCharacters(await toolHelp(tool, process.stdout));
    expect(help).toContain('\n  --version\n      Print the version of add-note.\n\nExit codes:\n');
    expect(help).toMatch(
      /\n  5 {2}Two versions changed the same thing\.\n  6 {2}A check found a difference\.\n  7 {2}A file, [^]*\n\nReport a bug: https:\/\/example\.test\/issues\n$/,
    );
    expect(help).not.toContain('Run add-note <command>');
  });
});
