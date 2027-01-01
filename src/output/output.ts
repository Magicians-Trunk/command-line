/** What a command line does when it cannot write its output, to stdout or to stderr. */

/** Marks the listener of this module, so that each copy of the package in a process finds it. */
const LISTENS = Symbol.for('@magicians/command-line/output-error');

/** The errors of each write to an output that is a closed pipe. */
const closedPipes = new WeakSet<Error>();

/**
 * Hears an error of an output. An output that is a closed pipe says nothing, and the command goes
 * on. Each other error stops the process, as it does with no listener, unless the command listens
 * for it too.
 */
function onOutputError(this: NodeJS.WriteStream, error: NodeJS.ErrnoException): void {
  if (error.code === 'EPIPE') {
    closedPipes.add(error);
  } else if (this.listenerCount('error') === 1) {
    throw error;
  }
}

const listener = Object.assign(onOutputError, { [LISTENS]: true });

/**
 * Keeps the process quiet when the program that reads its stdout or stderr stops early, as
 * `head -1` does. It lasts until the process ends, since the error can come after the command ends.
 */
export function quietOnClosedPipe(): void {
  for (const output of [process.stdout, process.stderr]) {
    if (!output.listeners('error').some((each) => LISTENS in each)) {
      output.on('error', listener);
    }
  }
}

/** Whether a command stopped on a write to an output that is a closed pipe. */
export const stoppedOnClosedPipe = (error: unknown): boolean =>
  error instanceof Error && closedPipes.has(error);
