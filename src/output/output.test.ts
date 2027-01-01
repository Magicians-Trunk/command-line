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
const writeError = (code: string) =>
  Object.assign(new Error(`write ${code}`), { code, syscall: 'write' });

/**
 * A made-up output. With a `code`, each write fails with the error of that code. The output stays
 * open after it, as the process's own does.
 */
class Output extends Writable {
  text = '';
  private readonly code: string | undefined;

  constructor(code?: string) {
    super();
    this.code = code;
  }

  override _write(chunk: Buffer, _: BufferEncoding, done: () => void): void {
    if (this.code === undefined) {
      this.text += String(chunk);
    } else {
      this.emit('error', writeError(this.code));
    }
    done();
  }
}

const own = Object.getOwnPropertyDescriptors(process);

/** Puts made-up outputs in place of the process's own, until the test ends. */
function outputs(stdout: Output, stderr = new Output()) {
  Object.defineProperty(process, 'stdout', { configurable: true, value: stdout });
  Object.defineProperty(process, 'stderr', { configurable: true, value: stderr });
  return { stdout, stderr };
}

afterEach(() => {
  Object.defineProperty(process, 'stdout', own.stdout);
  Object.defineProperty(process, 'stderr', own.stderr);
  vi.resetModules();
});

/** Runs the command line of a tool whose one command does `run`. */
function runs(run: ToolRun) {
  const save = defineCommand({ meta: { description: 'Save.' }, run });
  const tool: Tool = { ...notes, groups: [{ title: 'Save', commands: { save } }] };
  return runCommandLine(tool, ['save']);
}

/** Writes to stdout and waits until stdout has it all. */
const writesAndWaits = () => pipeline(Readable.from(['Plans\n']), process.stdout);

describe('an output that is a closed pipe', () => {
  it('says nothing for printJson in a program with no command line', () => {
    const { stderr } = outputs(new Output('EPIPE'));
    expect(() => printJson(['Plans'])).not.toThrow();
    expect(stderr.text).toBe('');
  });

  it.each([
    ['stdout', new Output('EPIPE'), new Output()],
    ['stderr', new Output(), new Output('EPIPE')],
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

  it('fails with no message when the command stops on it', async () => {
    const { stderr } = outputs(new Output('EPIPE'));
    expect(await runs(writesAndWaits)).toBe(EXIT.failed);
    expect(stderr.text).toBe('');
  });
});

describe('another error', () => {
  it('of the output stops the program', () => {
    outputs(new Output('ENOSPC'));
    expect(() => printJson(['Plans'])).toThrow('write ENOSPC');
  });

  it('of the output is told when the command stops on it', async () => {
    const { stderr } = outputs(new Output('ENOSPC'));
    expect(await runs(writesAndWaits)).toBe(EXIT.failed);
    expect(stderr.text).toMatch(/^write ENOSPC\n/);
  });

  it('of the output stops the program when two copies of the package listen', async () => {
    const { stdout } = outputs(new Output('ENOSPC'));
    await runs(() => {});
    vi.resetModules();
    const copy = await import('../json/json.ts');
    expect(() => copy.printJson(['Plans'])).toThrow('write ENOSPC');
    expect(stdout.listenerCount('error')).toBe(1);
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
