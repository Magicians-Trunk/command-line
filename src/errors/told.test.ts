import { describe, expect, it, vi } from 'vite-plus/test';
import {
  inheritedNames,
  LockedError,
  noteErrors,
  NoNoteError,
  notes,
} from '../../test/notes-tool.ts';
import { UsageError } from './errors.ts';
import { EXIT } from '../exit-codes/exit-codes.ts';
import type { ExitCode } from '../exit-codes/exit-codes.ts';
import { tell, tellBug, toldLine, toldOf } from './told.ts';
import type { Told } from './told.ts';

/** What `telling` wrote to stderr, and the exit code it gave back. */
function toldBy(telling: () => ExitCode) {
  const err = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    const exit = telling();
    return {
      stderr: err.mock.calls.map(([chunk]) => String(chunk)).join(''),
      exit,
    };
  } finally {
    err.mockRestore();
  }
}

/** What the system cannot read or write, as Node throws it: with its code, and the path when it is about one. */
const refused = (code: string, file?: string, syscall = 'open') =>
  Object.assign(new Error(`${code}: as Node says it`), { code, syscall, path: file });

describe('the line that tells an error', () => {
  it('is its message, for what the tool refuses', () => {
    expect(toldLine(new NoNoteError('No.'), [])).toBe('No.');
  });

  it('is the path and what is wrong with it, for what the system cannot read or write', () => {
    expect(toldLine(refused('ENOENT', '/a'), [])).toBe('There is no file or folder at /a.');
    expect(toldLine(refused('EEXIST', '/a'), [])).toBe('There is already a file or folder at /a.');
    expect(toldLine(refused('ENOTDIR', '/a'), [])).toBe('/a is not a folder.');
    expect(toldLine(refused('EISDIR', '/a'), [])).toBe('/a is a folder, not a file.');
    expect(toldLine(refused('EACCES', '/a'), [])).toBe('You do not have permission to use /a.');
    expect(toldLine(refused('EPERM', '/a'), [])).toBe('You do not have permission to use /a.');
    expect(toldLine(refused('EXDEV', '/a'), [])).toBe('EXDEV: as Node says it');
    expect(toldLine(refused('ENOENT'), [])).toBe('ENOENT: as Node says it');
  });

  it.each(['spawn', 'spawnSync'])(
    'is the program that is not there, for what %s cannot start',
    (start) => {
      const line = (program: string) =>
        toldLine(refused('ENOENT', program, `${start} ${program}`), []);
      expect(line('pandoc')).toBe('The program pandoc is not installed or not on the PATH.');
      expect(line('/opt/bin/pandoc')).toBe('There is no file or folder at /opt/bin/pandoc.');
      expect(line('bin\\pandoc.exe')).toBe('There is no file or folder at bin\\pandoc.exe.');
      expect(toldLine(refused('EACCES', 'pandoc', `${start} pandoc`), [])).toBe(
        'You do not have permission to use pandoc.',
      );
    },
  );

  it('is none for a bug, which keeps its stack trace', () => {
    for (const bug of [new TypeError('x'), new RangeError('x'), new ReferenceError('x')]) {
      expect(toldLine(bug, [])).toBeUndefined();
    }
    expect(toldLine(new SyntaxError('x'), [])).toBeUndefined();
    expect(toldLine('thrown as text', [])).toBeUndefined();
  });
});

describe('what to tell of an error', () => {
  const args = {
    note: { type: 'positional', description: 'The name of the note.' },
    quiet: { type: 'boolean' },
  } as const;

  it('is a usage error with the forms of only the arguments and options the command has', () => {
    expect(toldOf(new UsageError('Wrong.', ['quiet', 'gone']), args)).toEqual({
      exit: EXIT.usage,
      message: 'Wrong.',
      forms: [['--quiet', '', '--quiet']],
    });
  });

  it('has no form for a key that the command has only by inheritance', () => {
    expect(toldOf(new UsageError('Wrong.', [...inheritedNames]), args)?.forms).toEqual([]);
  });

  it('shows an option with no description in the usage as the help does, with the value it takes', () => {
    const told = toldOf(new UsageError('Wrong.', ['kind']), { kind: { type: 'string' } });
    expect(told?.forms).toEqual([['--kind', '', '--kind <kind>']]);
    expect(toldBy(() => tell('notes add', told!, false)).stderr).toBe(
      'Wrong.\n\n  --kind <kind>\n\nRun notes add --help to see its arguments and options.\n',
    );
  });

  it('is a usage error with the exit code that it gives', () => {
    expect(toldOf(new UsageError('Gone.', [], EXIT.notFound), args)?.exit).toBe(EXIT.notFound);
  });

  it('is one of the tool’s own errors with its exit code and the arguments and options it is about', () => {
    expect(toldOf(new NoNoteError('No note Plans.'), args, noteErrors)).toEqual({
      exit: EXIT.notFound,
      message: 'No note Plans.',
      forms: [['NOTE', 'The name of the note.', 'NOTE  The name of the note.']],
    });
    expect(toldOf(new LockedError('Locked.'), args, noteErrors)).toEqual({
      exit: EXIT.conflict,
      message: 'Locked.',
      forms: [],
    });
  });

  it('is one of the tool’s own errors also when its class extends a built-in bug class', () => {
    class WrongTagError extends TypeError {}
    const own = [{ type: WrongTagError, exit: EXIT.usage }];
    expect(toldOf(new WrongTagError('Wrong tag.'), args, own)).toEqual({
      exit: EXIT.usage,
      message: 'Wrong tag.',
      forms: [],
    });
    expect(toldOf(new TypeError('x'), args, own)).toBeUndefined();
  });

  it.each([
    ['Error', Error],
    ['TypeError', TypeError],
  ])('is none for a bug when the tool lists %s itself', (_, type) => {
    const own = [{ type, exit: EXIT.conflict }];
    expect(toldLine(new TypeError('x'), own)).toBeUndefined();
    expect(toldOf(new TypeError('x'), args, own)).toBeUndefined();
  });

  it('has the exit code of the listed class that extends a bug class, not of Error before it', () => {
    class WrongTagError extends TypeError {}
    const own = [
      { type: Error, exit: EXIT.conflict },
      { type: WrongTagError, exit: EXIT.usage },
    ];
    expect(toldOf(new WrongTagError('Wrong tag.'), args, own)?.exit).toBe(EXIT.usage);
    expect(toldOf(new Error('No.'), args, own)?.exit).toBe(EXIT.conflict);
  });

  it('is any other error with its line and its exit code, and none for a bug', () => {
    expect(toldOf(refused('EACCES', '/a'), args, noteErrors)).toEqual({
      exit: EXIT.denied,
      message: 'You do not have permission to use /a.',
      forms: [],
    });
    expect(toldOf(new TypeError('x'), args, noteErrors)).toBeUndefined();
    expect(toldOf('thrown as text', args, noteErrors)).toBeUndefined();
  });
});

describe('an error on stderr', () => {
  const told = {
    exit: EXIT.notFound,
    message: 'No note Plans.',
    forms: [['NOTE', 'The name of the note.', 'NOTE  The name of the note.']] as Told['forms'],
  };

  it('is what was wrong, the usage of its arguments and options, and where the help is', () => {
    expect(toldBy(() => tell('notes read', told, false))).toEqual({
      stderr:
        'No note Plans.\n\n  NOTE  The name of the note.\n\n' +
        'Run notes read --help to see its arguments and options.\n',
      exit: EXIT.notFound,
    });
  });

  it('has no usage when it is about no argument', () => {
    expect(toldBy(() => tell('notes read', { ...told, forms: [] }, false)).stderr).toBe(
      'No note Plans.\n\nRun notes read --help to see its arguments and options.\n',
    );
  });

  it('is one line of JSON with --json', () => {
    const { stderr, exit } = toldBy(() => tell('notes read', told, true));
    expect(stderr).toBe(
      '{"error":"not_found","message":"No note Plans.","arguments":["NOTE"],' +
        '"hint":"Run notes read --help to see its arguments and options."}\n',
    );
    expect(exit).toBe(EXIT.notFound);
  });
});

describe('a bug on stderr', () => {
  const report =
    '\n\nThis is a bug in notes. Report it at https://example.test/issues. Give the command line and the text above in the report.\n';

  it('is its stack trace and where to report it, with exit code 1', () => {
    const bug = new TypeError('x is not a function');
    expect(toldBy(() => tellBug(notes, bug, false))).toEqual({
      stderr: `${bug.stack}${report}`,
      exit: EXIT.failed,
    });
  });

  it('is its message when it has no stack trace, and the thrown value when it is no error', () => {
    const bug = new TypeError('x is not a function');
    delete bug.stack;
    expect(toldBy(() => tellBug(notes, bug, false)).stderr).toBe(`x is not a function${report}`);
    expect(toldBy(() => tellBug(notes, 'as text', false)).stderr).toBe(`as text${report}`);
  });

  it('says nothing of where to report it when the tool has no address', () => {
    const { bugs: _, ...tool } = notes;
    expect(toldBy(() => tellBug(tool, 'as text', false)).stderr).toBe(
      'as text\n\nThis is a bug in notes.\n',
    );
  });

  it('is one line of JSON with --json: its stack trace, and where to report it', () => {
    const bug = new TypeError('x is not a function');
    const { stderr, exit } = toldBy(() => tellBug(notes, bug, true));
    expect(stderr.indexOf('\n')).toBe(stderr.length - 1);
    expect(JSON.parse(stderr)).toEqual({
      error: 'failed',
      message: bug.stack,
      arguments: [],
      hint: 'This is a bug in notes. Report it at https://example.test/issues. Give the command line and the message in the report.',
    });
    expect(exit).toBe(EXIT.failed);
  });

  it('gives no address in its JSON when the tool has none', () => {
    const { bugs: _, ...tool } = notes;
    expect(JSON.parse(toldBy(() => tellBug(tool, 'as text', true)).stderr)).toEqual({
      error: 'failed',
      message: 'as text',
      arguments: [],
      hint: 'This is a bug in notes.',
    });
  });
});
