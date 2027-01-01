/** What a command line does when it cannot write its output, to stdout or to stderr. */
import { errorMonitor } from 'node:events';
import type { Writable } from 'node:stream';

/** Marks the listener of this module, so that each copy of the package in a process finds it. */
const LISTENS = Symbol.for('@magicians/command-line/output-error');

/** Marks the error of a write to a closed pipe, so that each copy of the package knows it. */
const CLOSED_PIPE = Symbol.for('@magicians/command-line/closed-pipe');

/** Whether an error says that the program that reads the output stopped. Windows also gives `EOF`. */
const isClosedPipe = ({ code, syscall }: NodeJS.ErrnoException) =>
  code === 'EPIPE' || (process.platform === 'win32' && code === 'EOF' && syscall === 'write');

/** The writes of an output that nobody reads. */
const DROPS: Required<Pick<Writable, '_write' | '_writev'>> = {
  _write: (_chunk, _encoding, done) => done(),
  _writev: (_chunks, done) => done(),
};

/**
 * Drops all that the command still writes to an output that is a closed pipe. It also ends each
 * wait for `drain`, which Node does not send after a write that fails.
 */
function dropRest(output: Writable): void {
  Object.assign(output, DROPS);
  if (output.writableNeedDrain) {
    // Node sends `drain` itself after this write, and no longer counts the output as full.
    output.write('');
  } else {
    output.emit('drain');
  }
}

/**
 * Hears an error of an output before any other listener. An output that is a closed pipe says
 * nothing, and the command goes on. Each other error stops the process, unless the command or its
 * host listens for it too.
 */
function onOutputError(this: Writable, error: NodeJS.ErrnoException): void {
  if (isClosedPipe(error)) {
    Object.defineProperty(error, CLOSED_PIPE, { value: true });
    dropRest(this);
  } else if (this.listenerCount('error') === 1) {
    throw error;
  }
}

/** Keeps Node from a stop on the error, which {@link onOutputError} has heard. */
const heard = Object.assign(() => {}, { [LISTENS]: true });

/**
 * Keeps the process quiet when the program that reads its stdout or stderr stops early, as
 * `head -1` does. It lasts until the process ends, since the error can come after the command ends.
 */
export function quietOnClosedPipe(): void {
  const outputs: Writable[] = [process.stdout, process.stderr];
  for (const output of outputs) {
    if (!output.listeners('error').some((each) => LISTENS in each)) {
      output.on(errorMonitor, onOutputError).on('error', heard);
    }
  }
}

/** Whether a command stopped on a write to an output that is a closed pipe. */
export const stoppedOnClosedPipe = (error: unknown): boolean =>
  error instanceof Error && CLOSED_PIPE in error;
