import { EXIT } from '../exit-codes/exit-codes.ts';
import type { ExitCode } from '../exit-codes/exit-codes.ts';
import { systemExit } from './system-errors.ts';

/**
 * A command line that cannot run as it stands. `about` holds the keys, in the command's `args`, of
 * the arguments and options whose usage shows what to give instead. The command line tells the
 * error as usage, not a stack trace, and exits with `exit`. That is a usage error, unless the
 * command line names what is not there, or what is there already.
 */
export class UsageError extends Error {
  readonly about: readonly string[];
  readonly exit: ExitCode;

  constructor(message: string, about: readonly string[], exit: ExitCode = EXIT.usage) {
    super(message);
    this.about = about;
    this.exit = exit;
    this.name = 'UsageError';
  }
}

/** The exit code for an error that is not a bug: what the system cannot read or write, or a failure. */
export const exitOf = (error: Error): ExitCode => systemExit(error) ?? EXIT.failed;
