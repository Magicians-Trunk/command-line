import { Console } from 'node:console';
import { once } from 'node:events';
import { Readable, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { notes } from '../../test/notes-tool.ts';
import { defineCommand } from '../commands/commands.ts';
import type { ToolRun } from '../commands/commands.ts';
import { EXIT } from '../exit-codes/exit-codes.ts';
import { printJson } from '../json/json.ts';
import { runCommandLine } from '../run/run.ts';
import type { Tool } from '../tool/tool.ts';

/** The error that the system gives a write that fails. */
const writeError = (code: string, syscall = 'write') =>
  Object.assign(new Error(`${syscall} ${code}`), { code, syscall });

/**
 * A made-up output. With an error, each write fails with it. Node then opens the output again, as it
 * does for the process's own.
 */
class Output extends Writable {
  text = '';
  private readonly error: Error | undefined;
  /** Node's own, which opens a stream again after its destroy. */
  declare _undestroy: () => void;

  constructor(error?: Error) {
    super();
    this.error = error;
  }

  override _write(chunk: Buffer, _: BufferEncoding, done: (error?: Error) => void): void {
    if (!this.error) {
      this.text += String(chunk);
    }
    process.nextTick(done, this.error);
  }

  override _destroy(error: Error | null, done: (error?: Error | null) => void): void {
    done(error);
    // oxlint-disable-next-line no-underscore-dangle -- Node gives it no other name.
    this._undestroy();
  }
}

/** An output whose reader stopped. */
const closed = () => new Output(writeError('EPIPE'));

const own = Object.getOwnPropertyDescriptors(process);

/** Puts made-up outputs in place of the process's own, until the test ends. */
function outputs(stdout: Output, stderr = new Output()) {
  Object.defineProperty(process, 'stdout', { configurable: true, value: stdout });
  Object.defineProperty(process, 'stderr', { configurable: true, value: stderr });
  return { stdout, stderr };
}

/** Runs the rest of the test as on an operating system. */
const on = (platform: NodeJS.Platform) =>
  Object.defineProperty(process, 'platform', { ...own.platform, value: platform });

const uncaught = process.listeners('uncaughtException');

/** The error that stops the process, in place of the stop, until the test ends. */
async function stop(): Promise<unknown> {
  process.removeAllListeners('uncaughtException');
  const [error] = await once(process, 'uncaughtException');
  return error;
}

afterEach(() => {
  Object.defineProperty(process, 'stdout', own.stdout);
  Object.defineProperty(process, 'stderr', own.stderr);
  Object.defineProperty(process, 'platform', own.platform);
  process.removeAllListeners('uncaughtException');
  for (const listener of uncaught) {
    process.on('uncaughtException', listener);
  }
  vi.resetModules();
});

/** A tool whose one command does `run`. */
const saving = (run: ToolRun): Tool => ({
  ...notes,
  groups: [
    {
      title: 'Save',
      commands: { save: defineCommand({ meta: { description: 'Save.' }, run }) },
    },
  ],
});

/** Runs the command line of a tool whose one command does `run`. */
const runs = (run: ToolRun) => runCommandLine(saving(run), ['save']);

/** Text that fills an output, so that Node says to wait for `drain`. */
const LONG = 'x'.repeat(200_000);

/** Writes to stdout and waits until stdout has it all. */
const writesAndWaits = () => pipeline(Readable.from(['Plans\n']), process.stdout);

/** Waits for an event of an output. Node's own `once` also listens for its errors. */
const heardOnce = (output: Writable, event: 'close' | 'drain') =>
  new Promise<void>((resolve) => output.once(event, resolve));

/** Waits until stdout says that it takes more. */
const drained = () => heardOnce(process.stdout, 'drain');

describe('an output that is a closed pipe', () => {
  it('says nothing for printJson in a program with no command line', async () => {
    const { stdout, stderr } = outputs(closed());
    printJson(['Plans']);
    await heardOnce(stdout, 'close');
    expect(stderr.text).toBe('');
  });

  it.each([
    ['stdout', closed(), new Output()],
    ['stderr', new Output(), closed()],
  ])('lets a command finish its files and keep its exit code: %s', async (_, stdout, stderr) => {
    outputs(stdout, stderr);
    const files: string[] = [];
    const exit = await runs(async () => {
      for (const file of ['a.md', 'b.md']) {
        process.stdout.write(`${file}\n`);
        process.stderr.write(`Wrote ${file}.\n`);
        await Promise.resolve();
        files.push(file);
      }
      return EXIT.difference;
    });
    expect(files).toEqual(['a.md', 'b.md']);
    expect(exit).toBe(EXIT.difference);
  });

  it.each([
    ['a long text', LONG],
    ['a short text', 'Plans\n'],
  ])('ends each wait of a command for drain after %s', async (_, text) => {
    const { stderr } = outputs(closed());
    const files: string[] = [];
    const exit = await runs(async () => {
      for (const file of ['a.md', 'b.md']) {
        if (!process.stdout.write(text)) {
          await drained();
        }
        files.push(file);
      }
    });
    expect({ files, exit, stderr: stderr.text }).toEqual({
      files: ['a.md', 'b.md'],
      exit: EXIT.done,
      stderr: '',
    });
  });

  it('takes the rest of several writes at once', async () => {
    const { stdout } = outputs(closed());
    const written = vi.fn<(error?: Error | null) => void>();
    await runs(async () => {
      process.stdout.write(LONG);
      await drained();
      stdout.cork();
      process.stdout.write('a', written);
      process.stdout.write('b', written);
      stdout.uncork();
      await new Promise((resolve) => process.stdout.write('c', resolve));
    });
    expect(written.mock.calls.map(([error]) => error ?? 'no error')).toEqual([
      'no error',
      'no error',
    ]);
  });

  it.each([
    ['at once', () => {}],
    ['after a long write', () => void process.stdout.write(LONG)],
  ])('fails with no message when the command stops on it %s', async (_, before) => {
    const { stderr } = outputs(closed());
    const exit = await runs(async () => {
      before();
      await writesAndWaits();
    });
    expect(exit).toBe(EXIT.failed);
    expect(stderr.text).toBe('');
  });

  it('fails with no message when another copy of the package listens', async () => {
    const { stdout, stderr } = outputs(closed());
    const copy = await import('../run/run.ts');
    vi.resetModules();
    const other = await import('../run/run.ts');
    expect(other.runCommandLine).not.toBe(copy.runCommandLine);
    for (const { runCommandLine: run } of [copy, other]) {
      await run(
        saving(() => {}),
        ['save'],
      );
    }
    expect(stdout.listenerCount('error')).toBe(1);
    expect(await other.runCommandLine(saving(writesAndWaits), ['save'])).toBe(EXIT.failed);
    expect(stderr.text).toBe('');
  });

  it('keeps the exit code of a help and of a usage error', async () => {
    const { stdout, stderr } = outputs(closed(), closed());
    const ended = Promise.all([heardOnce(stdout, 'close'), heardOnce(stderr, 'close')]);
    expect(await runCommandLine(notes, ['--help'])).toBe(EXIT.done);
    expect(await runCommandLine(notes, ['reed'])).toBe(EXIT.usage);
    await ended;
  });

  it('can have the code EOF on Windows', async () => {
    on('win32');
    const { stderr } = outputs(new Output(writeError('EOF')));
    expect(await runs(writesAndWaits)).toBe(EXIT.failed);
    expect(stderr.text).toBe('');
  });
});

describe('an output that works', () => {
  it('gives a command one drain for each wait', async () => {
    const { stdout } = outputs(new Output());
    const drains = vi.fn<() => void>();
    stdout.on('drain', drains);
    await runs(async () => {
      for (const _ of ['a.md', 'b.md']) {
        process.stdout.write(LONG);
        await drained();
      }
    });
    expect(drains).toHaveBeenCalledTimes(2);
  });
});

describe('another error', () => {
  it('of the output stops the process', async () => {
    const error = writeError('ENOSPC');
    outputs(new Output(error));
    const stopped = stop();
    printJson(['Plans']);
    expect(await stopped).toBe(error);
  });

  it('of the output stops the process after console.log', async () => {
    const error = writeError('EBADF');
    const { stdout } = outputs(new Output(error));
    const stopped = stop();
    await runs(() => new Console(stdout).log('Plans'));
    expect(await stopped).toBe(error);
  });

  it('of the output stops the process when two copies of the package listen', async () => {
    const error = writeError('ENOSPC');
    outputs(new Output(error));
    await runs(() => {});
    vi.resetModules();
    const copy = await import('../json/json.ts');
    const stopped = stop();
    copy.printJson(['Plans']);
    expect(await stopped).toBe(error);
  });

  it('of the output goes to a host that listens for it once', async () => {
    const error = writeError('ENOSPC');
    const { stdout } = outputs(new Output(error));
    const host = vi.fn<(error: Error) => void>();
    stdout.once('error', host);
    const ended = heardOnce(stdout, 'close');
    expect(await runs(() => void process.stdout.write('Plans\n'))).toBe(EXIT.done);
    await ended;
    expect(host).toHaveBeenCalledExactlyOnceWith(error);
  });

  it.each([
    ['ENOSPC', 'write', 'win32'],
    ['EOF', 'read', 'win32'],
    ['EOF', 'write', 'linux'],
  ] as const)('of the output is told when the command stops on it: %s', async (code, call, os) => {
    on(os);
    const { stderr } = outputs(new Output(writeError(code, call)));
    expect(await runs(writesAndWaits)).toBe(EXIT.failed);
    expect(stderr.text).toMatch(new RegExp(`^${call} ${code}\n`));
  });

  it('is told when the closed pipe is not an output', async () => {
    const { stderr } = outputs(new Output());
    const exit = await runs(() => {
      throw writeError('EPIPE');
    });
    expect(exit).toBe(EXIT.failed);
    expect(stderr.text).toMatch(/^write EPIPE\n/);
  });
});
