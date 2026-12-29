import { PassThrough } from 'node:stream';
import { runCommand } from 'citty';
import type { ArgsDef } from 'citty';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import {
  addNote,
  inheritedNames,
  inheritedOptionNames,
  LockedError,
  NoNoteError,
  notes,
  pinNote,
  reading,
  sealed,
  steps,
  vault,
} from '../../test/notes-tool.ts';
import { defineCommand, lazyCommands } from '../commands/commands.ts';
import type { Commands, ToolRun } from '../commands/commands.ts';
import { EXIT } from '../exit-codes/exit-codes.ts';
import type { ExitCode } from '../exit-codes/exit-codes.ts';
import type { InputCommand } from '../input/input.ts';
import { runCommandLine, usageErrorOf } from './run.ts';
import { commandKeeping } from './tool-command.ts';
import type { Tool, ToolError } from '../tool/tool.ts';

const read = reading.notes;

afterEach(() => {
  reading.notes = read;
  vi.unstubAllEnvs();
});

/** What `notes` with these arguments wrote, and the exit code its run gave back. */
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

/** Stops the next `notes read` on `thrown`. */
function stopsOn(thrown: unknown) {
  reading.notes = () => {
    throw thrown;
  };
}

/** A tool that is one command, which needs the option `name`, or `-n`, by its args or by its schema. */
function needing(name: string, by: 'args' | 'schema'): Tool {
  const args: ArgsDef = {
    [name]: { type: 'string', description: 'The value.', alias: 'n', required: by === 'args' },
  };
  const command = defineCommand({ args, run: () => void process.stdout.write('Ran.\n') });
  const checked: InputCommand = { ...command, input: z.object({ [name]: z.string() }) };
  return {
    name: 'need',
    description: 'Need.',
    groups: [],
    command: by === 'args' ? command : checked,
    examples: {},
    errors: [],
  };
}

const readHelp = 'Run notes read --help to see its arguments and options.\n';

describe('a command line', () => {
  it('runs the command that it names, with its result on stdout', async () => {
    expect(await ran(['read', 'Plans'])).toEqual({
      stdout: 'Note Plans\n',
      stderr: '',
      exit: EXIT.done,
    });
    expect((await ran(['read', 'Plans', '--json'])).stdout).toBe('{\n  "text": "Note Plans"\n}\n');
  });

  it('prints the version only when it is all that the command line has', async () => {
    expect((await ran(['--version'])).stdout).toBe('1.2.3\n');
    expect((await ran(['read', 'Plans', '--version'])).stderr).toContain('no option --version');
  });

  it('has no version when the tool tells none', async () => {
    const { tellVersion: _, ...tool } = notes;
    const { stderr, exit } = await ran(['--version'], tool);
    expect(stderr).toMatch(/^notes has no option --version\./);
    expect(exit).toBe(EXIT.usage);
  });

  it('prints the help of the tool, of a command group or of a command on stdout', async () => {
    expect((await ran(['--help'])).stdout).toMatch(/^notes: Read and change notes\.\n/);
    expect((await ran(['tag', '-h'])).stdout).toMatch(/^notes tag: Change the tags of a note\.\n/);
    expect((await ran(['read', '--help'])).stdout).toMatch(/^notes read: Print a note\.\n/);
  });

  it('takes nothing after -- as an option', async () => {
    expect((await ran(['read', '--', '--help'])).stdout).toBe('Note --help\n');
  });

  it("gives back the version's exit code, and sets none on the process", async () => {
    const tool: Tool = { ...notes, tellVersion: () => EXIT.failed };
    expect((await ran(['--version'], tool)).exit).toBe(EXIT.failed);
    expect(process.exitCode).toBeUndefined();
  });
});

/** `notes`, whose version function stops on `thrown`. */
const versionStopsOn = (thrown: unknown): Tool => ({
  ...notes,
  tellVersion() {
    throw thrown;
  },
});

describe('a version function that stops', () => {
  it('tells one of the tool’s own errors with its exit code', async () => {
    expect(await ran(['--version'], versionStopsOn(new LockedError('Locked.')))).toEqual({
      stdout: '',
      stderr: 'Locked.\n\nRun notes --help to see its arguments and options.\n',
      exit: EXIT.conflict,
    });
  });

  it('tells a bug with its stack trace and where to report it', async () => {
    const bug = new TypeError('x is not a function');
    expect(await ran(['--version'], versionStopsOn(bug))).toEqual({
      stdout: '',
      stderr: `${bug.stack}\n\nThis is a bug in notes. Report it at https://example.test/issues. Give the command line and the text above in the report.\n`,
      exit: EXIT.failed,
    });
  });
});

/** A tool whose command `end` ends when `ending` settles, with what it gives back. */
function endingTool(ending: ToolRun): Tool {
  const end = defineCommand({ meta: { description: 'End.' }, run: ending });
  return { ...notes, groups: [{ title: 'End', commands: { end } }] };
}

describe('the exit code of a run', () => {
  it('is the one that its command gives back, or done when it gives back none', async () => {
    expect(
      (
        await ran(
          ['end'],
          endingTool(async () => EXIT.difference),
        )
      ).exit,
    ).toBe(EXIT.difference);
    expect(
      (
        await ran(
          ['end'],
          endingTool(async () => {}),
        )
      ).exit,
    ).toBe(EXIT.done);
    expect(process.exitCode).toBeUndefined();
  });

  it('stays its own while a command of another run goes on and fails', async () => {
    const left = Promise.withResolvers<ExitCode>();
    const out = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    try {
      const leftRun = runCommandLine(
        endingTool(() => left.promise),
        ['end'],
      );
      expect(await runCommandLine(notes, ['read', 'Plans'])).toBe(EXIT.done);
      left.resolve(EXIT.failed);
      expect(await leftRun).toBe(EXIT.failed);
      expect(process.exitCode).toBeUndefined();
    } finally {
      out.mockRestore();
    }
  });
});

describe('a wrong command line', () => {
  it('names the nearest command, when one is near, and exits 2', async () => {
    expect(await ran(['reed'])).toEqual({
      stdout: '',
      stderr:
        'notes has no command reed. The nearest command is read.\nRun notes --help to see its commands.\n',
      exit: EXIT.usage,
    });
    expect((await ran(['tag', 'nothing'])).stderr).toBe(
      'notes tag has no command nothing.\nRun notes tag --help to see its commands.\n',
    );
  });

  it('names what to use in place of a command that people try', async () => {
    const bare: Tool = {
      name: 'bare',
      description: 'D.',
      groups: [],
      examples: {},
      errors: [],
      instead: { 'bare list': 'To list them, use bare show.' },
    };
    expect((await ran(['list'], bare)).stderr).toMatch(
      /^bare has no command list\. To list them, use bare show\.\n/,
    );
    expect((await ran(['help'], bare)).stderr).toMatch(
      /^bare has no command help\. For the help, use bare --help\.\n/,
    );
  });

  it('names the wrong command of a tool that has no commands', async () => {
    const bare: Tool = { name: 'bare', description: 'D.', groups: [], examples: {}, errors: [] };
    expect(await ran(['nope'], bare)).toEqual({
      stdout: '',
      stderr: 'bare has no command nope.\nRun bare --help to see its commands.\n',
      exit: EXIT.usage,
    });
    const { stderr, exit } = await ran([], bare);
    expect(stderr).toMatch(/^bare needs a command\.\n\nbare: D\.\n/);
    expect(exit).toBe(EXIT.usage);
  });

  it.each(inheritedNames)('has no command named %s, also with --help', async (name) => {
    for (const rawArgs of [[name], [name, '--help']]) {
      expect(await ran(rawArgs)).toEqual({
        stdout: '',
        stderr: `notes has no command ${name}.\nRun notes --help to see its commands.\n`,
        exit: EXIT.usage,
      });
    }
    expect(await ran(['tag', name])).toEqual({
      stdout: '',
      stderr: `notes tag has no command ${name}.\nRun notes tag --help to see its commands.\n`,
      exit: EXIT.usage,
    });
  });

  it('runs a command of its own named after a name that every object inherits, and names it as the nearest', async () => {
    const own: Tool = {
      name: 'own',
      description: 'Own.',
      groups: [
        {
          title: 'Own',
          commands: {
            toString: defineCommand({ run: () => void process.stdout.write('Ran.\n') }),
            construct: defineCommand({ run() {} }),
          },
        },
      ],
      examples: {},
      errors: [],
    };
    expect(await ran(['toString'], own)).toEqual({ stdout: 'Ran.\n', stderr: '', exit: EXIT.done });
    expect(await ran(['constructor'], own)).toEqual({
      stdout: '',
      stderr:
        'own has no command constructor. The nearest command is construct.\nRun own --help to see its commands.\n',
      exit: EXIT.usage,
    });
  });

  it.each([
    ['toString', ''],
    ['constructor', ''],
    [
      '__proto__',
      ' If --__proto__ is the value of an option, write it after an equals sign, such as --option=--__proto__.',
    ],
    ['hasOwnProperty', ''],
  ])('has no option named %s', async (name, asValue) => {
    expect(await ran(['read', 'Plans', `--${name}`])).toEqual({
      stdout: '',
      stderr: `notes read has no option --${name}.${asValue}\n\n${readHelp}`,
      exit: EXIT.usage,
    });
    expect(await ran([`--${name}`, 'read', 'Plans'])).toEqual({
      stdout: '',
      stderr: `notes has no option --${name}.${asValue}\nRun notes --help to see its commands.\n`,
      exit: EXIT.usage,
    });
  });

  it.each(inheritedOptionNames)(
    'needs a required option named %s, and takes it under its name or its alias',
    async (name) => {
      const tool = needing(name, 'args');
      expect(await ran([], tool)).toEqual({
        stdout: '',
        stderr: `need needs -n, --${name}.\n\n  -n, --${name}  The value.\n\nRun need --help to see its arguments and options.\n`,
        exit: EXIT.usage,
      });
      const done = { stdout: 'Ran.\n', stderr: '', exit: EXIT.done };
      expect(await ran([`--${name}`, 'Plans'], tool)).toEqual(done);
      expect(await ran(['-n', 'Plans'], tool)).toEqual(done);
    },
  );

  it.each([[[]], [['--help']], [['Plans']], [['--__proto__', 'Plans']], [['-n', 'Plans']]])(
    'tells an option named __proto__ as a bug in the tool, for %j',
    async (rawArgs) => {
      const { stdout, stderr, exit } = await ran(rawArgs, needing('__proto__', 'args'));
      expect({ stdout, exit }).toEqual({ stdout: '', exit: EXIT.failed });
      expect(stderr).toMatch(
        /^TypeError: An option cannot be named __proto__, since the parser drops its value\. Give it another name\.\n/,
      );
      expect(stderr).toMatch(/\n\nThis is a bug in need\.\n$/);
    },
  );

  it('needs a command of the tool, with nothing else on the command line', async () => {
    expect((await ran([])).stderr).toMatch(/^notes needs a command\.\n\nnotes: Read and change/);
  });

  it('needs a command of a command group: it tells its help on stderr', async () => {
    const { stdout, stderr, exit } = await ran(['tag']);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^notes tag needs a command\.\n\nnotes tag: Change the tags of a note/);
    expect(exit).toBe(EXIT.usage);
  });

  it('is one line of JSON with --json, for a command that is not there and a command group with none', async () => {
    const { stdout, stderr, exit } = await ran(['reed', '--json']);
    expect(stdout).toBe('');
    expect(stderr.endsWith('}\n')).toBe(true);
    expect(JSON.parse(stderr)).toEqual({
      error: 'usage_error',
      message: 'notes has no command reed. The nearest command is read.',
      arguments: [],
      hint: 'Run notes --help to see its commands.',
    });
    expect(exit).toBe(EXIT.usage);
    const noCommand = await ran(['tag', '--json']);
    expect(JSON.parse(noCommand.stderr)).toEqual({
      error: 'usage_error',
      message: 'notes tag needs a command.',
      arguments: [],
      hint: 'Run notes tag --help to see its commands.',
    });
    expect(noCommand.exit).toBe(EXIT.usage);
    expect((await ran(['reed', '--', '--json'])).stderr).toMatch(/^notes has no command reed\./);
  });

  it('tells the help with the colours of stderr, where it goes, not of stdout', async () => {
    vi.stubEnv('FORCE_COLOR', undefined);
    const streams: {
      readonly stdout: NodeJS.WritableStream;
      readonly stderr: NodeJS.WritableStream;
    } = process;
    const [out, err] = [new PassThrough(), new PassThrough()];
    const spies = [
      vi.spyOn(streams, 'stdout', 'get').mockReturnValue(Object.assign(out, { isTTY: true })),
      vi.spyOn(streams, 'stderr', 'get').mockReturnValue(Object.assign(err, { isTTY: false })),
    ];
    try {
      await runCommandLine(notes, ['tag']);
      await runCommandLine(notes, ['tag', '--help']);
    } finally {
      for (const spy of spies) {
        spy.mockRestore();
      }
    }
    expect(String(err.read())).toContain('\nUsage: notes tag <command>\n');
    expect(String(out.read())).toContain('\u001B[1mUsage:');
  });

  it('names each absent argument and option', async () => {
    expect(await ran(['tag', 'set'])).toEqual({
      stdout: '',
      stderr:
        'notes tag set needs NOTE, --to.\n\n  NOTE  The name of the note.\n  --to  The tag.\n\n' +
        'Run notes tag set --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
  });

  it('stops on an option that the command does not have, before the command runs', async () => {
    stopsOn(new Error('It ran.'));
    expect(await ran(['read', 'Plans', '--jsn'])).toEqual({
      stdout: '',
      stderr: `notes read has no option --jsn. The nearest option is --json.\n\n${readHelp}`,
      exit: EXIT.usage,
    });
  });

  it('stops on an option before the command name that the tool does not have', async () => {
    stopsOn(new Error('It ran.'));
    expect(await ran(['--hlep', 'read', 'Plans'])).toEqual({
      stdout: '',
      stderr:
        'notes has no option --hlep. The nearest option is --help.\nRun notes --help to see its commands.\n',
      exit: EXIT.usage,
    });
    expect((await ran(['tag', '--versio', 'set', 'Plans', '--to', 'a'])).stderr).toBe(
      'notes tag has no option --versio.\nRun notes tag --help to see its commands.\n',
    );
    expect((await ran(['--versoin', '-x'])).stderr).toContain('The nearest option is --version.');
    expect((await ran(['-x'])).stderr).toMatch(/^notes has no option -x\.\n/);
    expect((await ran(['-xyz', 'read', 'Plans'])).stderr).toMatch(
      /^notes has no option -xyz\. If -xyz is the value of an option, write it after an equals sign, such as --option=-xyz\.\n/,
    );
  });

  it('tells an option before the command name as one line of JSON with --json, also before it', async () => {
    expect(JSON.parse((await ran(['--json', 'read', 'Plans'])).stderr)).toEqual({
      error: 'usage_error',
      message: 'notes has no option --json.',
      arguments: [],
      hint: 'Run notes --help to see its commands.',
    });
    const { stderr, exit } = await ran(['--nope', 'read', 'Plans', '--json']);
    expect(JSON.parse(stderr)).toMatchObject({ error: 'usage_error' });
    expect(exit).toBe(EXIT.usage);
  });

  it('takes the options of the tool before the command name', async () => {
    expect((await ran(['--help', 'read'])).stdout).toMatch(/^notes read: Print a note\.\n/);
    expect((await ran(['tag', '-h', 'set'])).stdout).toMatch(/^notes tag set: Set a tag\.\n/);
    expect((await ran(['--version', 'read', 'Plans'])).stdout).toBe('Note Plans\n');
    expect((await ran(['--version', '--help'])).stdout).toMatch(/^notes: Read and change notes\./);
    expect((await ran(['--', 'read', 'Plans'])).stdout).toBe('Note Plans\n');
  });
});

describe('a command that stops', () => {
  it('tells one of the tool’s own errors with its exit code, arguments and options', async () => {
    stopsOn(new NoNoteError('No note Plans.'));
    expect(await ran(['read', 'Plans'])).toEqual({
      stdout: '',
      stderr: `No note Plans.\n\n  NOTE  The name of the note.\n\n${readHelp}`,
      exit: EXIT.notFound,
    });
    stopsOn(new LockedError('Locked.'));
    expect(await ran(['read', 'Plans'])).toMatchObject({
      stderr: `Locked.\n\n${readHelp}`,
      exit: EXIT.conflict,
    });
  });

  it('tells its error as one line of JSON with --json, but not after --', async () => {
    stopsOn(new NoNoteError('No note Plans.'));
    expect(JSON.parse((await ran(['read', 'Plans', '--json'])).stderr)).toEqual({
      error: 'not_found',
      message: 'No note Plans.',
      arguments: ['NOTE'],
      hint: readHelp.trim(),
    });
    expect((await ran(['read', '--', '--json'])).stderr).toMatch(/^No note Plans\.\n/);
    expect(JSON.parse((await ran(['read', '--json'])).stderr)).toMatchObject({
      error: 'usage_error',
      message: 'notes read needs NOTE.',
    });
  });

  it('tells an own error whose class extends a built-in bug class with its exit code', async () => {
    class WrongWidthError extends TypeError {}
    const tool = {
      ...notes,
      errors: [{ type: WrongWidthError, exit: EXIT.usage, about: ['width'] }],
    };
    stopsOn(new WrongWidthError('The width is wrong.'));
    expect(await ran(['read', 'Plans'], tool)).toEqual({
      stdout: '',
      stderr: `The width is wrong.\n\n  -w, --width  The width.\n\n${readHelp}`,
      exit: EXIT.usage,
    });
  });

  it('tells a program that is not installed as one, and exits 1', async () => {
    stopsOn(
      Object.assign(new Error('spawn pandoc ENOENT'), {
        code: 'ENOENT',
        syscall: 'spawn pandoc',
        path: 'pandoc',
      }),
    );
    expect(await ran(['read', 'Plans'])).toEqual({
      stdout: '',
      stderr: `The program pandoc is not installed or not on the PATH.\n\n${readHelp}`,
      exit: EXIT.failed,
    });
  });

  it('tells a bug with its stack trace and where to report it, and exits 1', async () => {
    const bug = new TypeError('x is not a function');
    stopsOn(bug);
    expect(await ran(['read', 'Plans'])).toEqual({
      stdout: '',
      stderr: `${bug.stack}\n\nThis is a bug in notes. Report it at https://example.test/issues. Give the command line and the text above in the report.\n`,
      exit: EXIT.failed,
    });
  });

  it('tells a bug as one line of JSON with --json', async () => {
    const bug = new TypeError('x is not a function');
    stopsOn(bug);
    const { stdout, stderr, exit } = await ran(['read', 'Plans', '--json']);
    expect(stdout).toBe('');
    expect(JSON.parse(stderr)).toMatchObject({ error: 'failed', message: bug.stack });
    expect(exit).toBe(EXIT.failed);
  });
});

describe('a command that runs with the parser alone', () => {
  it('still stops on an option that it does not have', async () => {
    const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    try {
      const ended = { exit: EXIT.done };
      await runCommand(commandKeeping(notes, ended), { rawArgs: ['read', 'Plans', '--jsn'] });
      expect(String(err.mock.calls[0]?.[0])).toMatch(/^notes read has no option --jsn\./);
      expect(ended.exit).toBe(EXIT.usage);
    } finally {
      err.mockRestore();
    }
  });
});

describe('a tool that is one command', () => {
  afterEach(() => void steps.splice(0));

  it('runs its command, between its setup and cleanup', async () => {
    expect(await ran(['Trips'], addNote)).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
    expect(steps).toEqual(['setup', 'add Trips input true no-input undefined', 'cleanup']);
    expect(await ran(['Trips', '--kind', 'list', '--tone', 'dry'], addNote)).toMatchObject({
      exit: EXIT.done,
    });
  });

  it('never gives --no-input to an option named input', async () => {
    await ran(['Trips', '--no-input'], addNote);
    expect(steps).toContain('add Trips input true no-input true');
  });

  it('reads --no-input as an option only before --', async () => {
    await ran(['--no-input', '--', 'Trips'], addNote);
    await ran(['--', '--no-input'], addNote);
    expect(steps.filter((step) => step.startsWith('add'))).toEqual([
      'add Trips input true no-input true',
      'add --no-input input true no-input undefined',
    ]);
  });

  it('agrees to its yes or no question with --yes, and asks nothing', async () => {
    expect(await ran(['Old', '--yes'], addNote)).toEqual({
      stdout: '',
      stderr: '',
      exit: EXIT.done,
    });
    expect(steps).toContain('add Old input true no-input undefined');
  });

  it('changes nothing and fails when nobody can answer its question, and says how to go ahead', async () => {
    const help = 'Run add-note --help to see its arguments and options.\n';
    expect(await ran(['Old'], addNote)).toEqual({
      stdout: '',
      stderr:
        'Nothing changed, because there is no terminal for the question. To go ahead, run the command again with --yes.\n\n' +
        help,
      exit: EXIT.failed,
    });
    expect((await ran(['Old', '--no-input'], addNote)).stderr).toBe(
      'Nothing changed, because --no-input turns off the question. To go ahead, run the command again with --yes.\n\n' +
        help,
    );
    expect(steps.filter((step) => step.startsWith('add'))).toEqual([]);
  });

  it('prints its own help, with each exit code in full', async () => {
    const { stdout } = await ran(['--help'], addNote);
    expect(stdout).toMatch(/^add-note: Add a note\.\n\nUsage: add-note <NOTE> \[options\]\n/);
    expect(stdout).toContain('\n  Add the note Trips.\n    add-note Trips\n');
    expect(stdout).toContain('\nExit codes:\n  0  The command did all that you told it to do.\n');
    expect(stdout).not.toContain('Report a bug');
  });

  it('tells a wrong command line, an absent argument and its own errors as usage', async () => {
    expect((await ran(['Trips', '--inptu'], addNote)).stderr).toBe(
      'add-note has no option --inptu. The nearest option is --input.\n\n' +
        'Run add-note --help to see its arguments and options.\n',
    );
    expect(await ran([], addNote)).toMatchObject({
      stderr: expect.stringMatching(/^add-note needs NOTE\./),
      exit: EXIT.usage,
    });
    expect(await ran(['Trips', '--kind', 'lsit'], addNote)).toEqual({
      stdout: '',
      stderr:
        '--kind takes plain, list, or table, not lsit. The nearest value is list.\n\n' +
        '  --kind  The kind of note.\n\nRun add-note --help to see its arguments and options.\n',
      exit: EXIT.usage,
    });
    expect((await ran(['Trips', '--kind=tune'], addNote)).stderr).toMatch(
      /^--kind takes plain, list, or table, not tune\.\n/,
    );
    expect(steps).toEqual([]);
    expect(await ran(['Plans'], addNote)).toEqual({
      stdout: '',
      stderr:
        'Plans is there already.\n\n  NOTE  The name of the note.\n\n' +
        'Run add-note --help to see its arguments and options.\n',
      exit: EXIT.conflict,
    });
  });
});

/** `notes`, with a setup of its own. */
const withSetup = (setup: () => void) => ({ ...notes, command: { setup } });

/** A setup that stops on `error`. */
const stops = (error: Error) => () => {
  throw error;
};

describe('the setup of a command on the way', () => {
  it('runs before the command that the command line names, also after --', async () => {
    const seen: string[] = [];
    reading.notes = (note) => (seen.push(`read ${note}`), note);
    await ran(
      ['--', 'read', 'Plans'],
      withSetup(() => void seen.push('setup')),
    );
    expect(seen).toEqual(['setup', 'read Plans']);
  });

  it('tells an error of its own as usage, and a bug as a bug', async () => {
    expect(await ran(['read', 'Plans'], withSetup(stops(new LockedError('Locked.'))))).toEqual({
      stdout: '',
      stderr: 'Locked.\n\nRun notes read --help to see its arguments and options.\n',
      exit: EXIT.conflict,
    });
    const { stderr } = await ran(['read', 'Plans'], withSetup(stops(new TypeError('x'))));
    expect(stderr).toContain('This is a bug in notes.');
  });
});

describe('a hidden command', () => {
  it('is in the help only with --all, and the help says so without it', async () => {
    const { stdout } = await ran(['--help'], vault);
    expect(stdout).not.toContain('Passed through:');
    expect(stdout).toContain(
      '\nSecrets:\n  secret  Read and write secrets.\n\n' +
        '--all also lists api: The API of the vault, passed through.\n\n',
    );
    const all = (await ran(['--help', '--all'], vault)).stdout;
    expect(all).toContain('\nPassed through:\n  api  The API of the vault, passed through.\n');
    expect(all).not.toContain('--all also lists');
  });

  it('is in the help of its command group only with --all, also in a group of its own', async () => {
    const nested = { ...vault, groups: vault.groups.slice(0, 1) };
    expect((await ran(['secret', '--help'], nested)).stdout).toContain(
      '\nCommands:\n  read  Read a secret.\n\n--all also lists quiet.\n',
    );
    expect((await ran(['secret', '--all'], nested)).stderr).toContain('\n  quiet  \n');
  });

  it('runs as any command does', async () => {
    expect(await ran(['api', 'seal'], vault)).toEqual({ stdout: '', stderr: '', exit: EXIT.done });
    expect(sealed).toEqual(['seal']);
  });

  it('is not there in a tool that hides none, which takes no --all', async () => {
    expect((await ran(['--all'])).stderr).toMatch(/^notes has no option --all\./);
  });
});

/** A tool with a module of commands in each help group, which notes each load of a module. */
function lazily() {
  const loaded: string[] = [];
  const reads = {
    read: defineCommand({
      meta: { description: 'Print a note.' },
      run: () => void process.stdout.write('A note\n'),
    }),
  };
  const losses = {
    lose: defineCommand({
      meta: { description: 'Lose a note.' },
      run() {
        throw new NoNoteError('No note to lose.');
      },
    }),
  };
  /** Notes the load of the module `name`, which holds `commands`. */
  const loader =
    <Loaded extends Commands>(name: string, commands: Loaded) =>
    async () => {
      loaded.push(name);
      return commands;
    };
  const errors = vi.fn<() => ToolError[]>(() => [{ type: NoNoteError, exit: EXIT.notFound }]);
  const tool: Tool = {
    name: 'lazy',
    description: 'Loads each command when it runs.',
    groups: [
      { title: 'Read', commands: lazyCommands({ read: true }, loader('reads', reads)) },
      { title: 'Lose', commands: lazyCommands({ lose: true }, loader('losses', losses)) },
    ],
    examples: {},
    errors,
  };
  return { tool, loaded, errors };
}

describe('a tool whose commands load lazily', () => {
  it('loads only the module of the command it runs, and its errors only when one stops', async () => {
    const { tool, loaded, errors } = lazily();
    expect(await ran(['read'], tool)).toEqual({ stdout: 'A note\n', stderr: '', exit: EXIT.done });
    expect(loaded).toEqual(['reads']);
    expect(errors).not.toHaveBeenCalled();
    expect(await ran(['lose'], tool)).toMatchObject({
      stderr: expect.stringMatching(/^No note to lose\./),
      exit: EXIT.notFound,
    });
    expect(loaded).toEqual(['reads', 'losses']);
    expect(errors).toHaveBeenCalledOnce();
  });

  it('loads every module for the help of the tool', async () => {
    const { tool, loaded } = lazily();
    expect((await ran(['--help'], tool)).stdout).toContain('  read  Print a note.\n');
    expect(loaded.toSorted()).toEqual(['losses', 'reads']);
  });
});

describe('a tool that cannot load what it needs', () => {
  /** What stopped a load, as a release with a file missing has it. */
  const missing = Object.assign(new Error("Cannot find module './kept-x.mjs'"), {
    code: 'ERR_MODULE_NOT_FOUND',
  });

  it('tells a command whose module does not load as a bug, and exits 1', async () => {
    const { tool } = lazily();
    const broken: Tool = {
      ...tool,
      groups: [
        { title: 'Read', commands: lazyCommands({ read: true }, () => Promise.reject(missing)) },
      ],
    };
    const { stdout, stderr, exit } = await ran(['read'], broken);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^Error: Cannot find module '\.\/kept-x\.mjs'\n/);
    expect(stderr).toMatch(/\n\nThis is a bug in lazy\.\n$/);
    expect(exit).toBe(EXIT.failed);
    expect((await ran(['--help'], broken)).exit).toBe(EXIT.failed);
  });

  it('tells it as one line of JSON with --json', async () => {
    const { tool } = lazily();
    const broken: Tool = {
      ...tool,
      groups: [
        { title: 'Read', commands: lazyCommands({ read: true }, () => Promise.reject(missing)) },
      ],
    };
    const { stderr, exit } = await ran(['read', '--json'], broken);
    const lines = stderr.trimEnd().split('\n');
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({
      error: 'failed',
      hint: 'This is a bug in lazy.',
    });
    expect(JSON.parse(lines[0]!).message).toContain("Cannot find module './kept-x.mjs'");
    expect(exit).toBe(EXIT.failed);
  });

  it('tells the error a command stopped on, and why its own errors did not load, as a bug', async () => {
    const { tool } = lazily();
    const broken: Tool = { ...tool, errors: () => Promise.reject(missing) };
    const { stderr, exit } = await ran(['lose'], broken);
    expect(stderr).toMatch(/^OwnErrorsNotLoaded: lazy could not load its own errors/);
    expect(stderr).toContain('No note to lose.');
    expect(stderr).toContain("Cannot find module './kept-x.mjs'");
    expect(exit).toBe(EXIT.failed);
  });

  it('tells an error of a setup on the way the same way, when its own errors do not load', async () => {
    const { tool } = lazily();
    const broken: Tool = {
      ...tool,
      command: {
        setup() {
          throw new NoNoteError('No notes to set up.');
        },
      },
      errors: () => Promise.reject(missing),
    };
    const { stderr, exit } = await ran(['read'], broken);
    expect(stderr).toMatch(/^OwnErrorsNotLoaded: lazy could not load its own errors/);
    expect(stderr).toContain('No notes to set up.');
    expect(exit).toBe(EXIT.failed);
  });
});

describe('the usage error of a command line, before its command runs', () => {
  it.each([
    [['read', 'Plans', '--json'], undefined],
    [['--version'], undefined],
    [['read', '--help'], undefined],
    [['tag', '-h'], undefined],
    [['reed'], 'notes has no command reed. The nearest command is read.'],
    [['tag', 'nope'], 'notes tag has no command nope.'],
    [['tag', 'set', 'Plans', '--to', 'a'], undefined],
    [['tag'], 'notes tag needs a command.'],
    [['--hlep', 'read', 'Plans'], 'notes has no option --hlep. The nearest option is --help.'],
    [['read', 'Plans', '--jsn'], 'notes read has no option --jsn. The nearest option is --json.'],
    [['tag', 'set', 'Plans'], 'notes tag set needs --to.'],
  ])('for notes %j is %j, and runs nothing', async (rawArgs, error) => {
    const out = vi.spyOn(process.stdout, 'write');
    try {
      expect(await usageErrorOf(notes, rawArgs)).toBe(error);
      expect(out).not.toHaveBeenCalled();
      expect(process.exitCode).toBeUndefined();
    } finally {
      out.mockRestore();
    }
  });

  it.each([
    [[], 'pin-note needs --title and --count.'],
    [['--count', '2'], 'pin-note needs --title.'],
    [['--title', 'Plans', '--count', '2'], undefined],
    [['--title', 'Plans', '--count', 'two'], undefined],
  ])(
    'for a command with the schema of its input, %j names what the schema requires: %j',
    async (rawArgs, error) => {
      expect(await usageErrorOf(pinNote, rawArgs)).toBe(error);
    },
  );

  it.each(inheritedOptionNames)(
    'names a required option named %s that the command line does not give',
    async (name) => {
      for (const by of ['args', 'schema'] as const) {
        expect(await usageErrorOf(needing(name, by), [])).toBe(`need needs -n, --${name}.`);
        expect(await usageErrorOf(needing(name, by), ['-n', 'Plans'])).toBeUndefined();
      }
    },
  );

  it('names the values that an option takes', async () => {
    expect(await usageErrorOf(addNote, ['Draft', '--kind', 'tabel'])).toBe(
      '--kind takes plain, list, or table, not tabel. The nearest value is table.',
    );
  });
});
