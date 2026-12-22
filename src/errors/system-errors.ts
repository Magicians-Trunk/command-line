/** What the system cannot read or write: its sentence, and its exit code. */
import { EXIT } from '../exit-codes/exit-codes.ts';
import type { ExitCode } from '../exit-codes/exit-codes.ts';

/** What the system cannot read or write, by the code that Node gives, as a sentence about the path. */
const REFUSED: Record<string, (path: string) => string> = {
  ENOENT: (path) => `There is no file or folder at ${path}.`,
  EEXIST: (path) => `There is already a file or folder at ${path}.`,
  ENOTDIR: (path) => `${path} is not a folder.`,
  EISDIR: (path) => `${path} is a folder, not a file.`,
  EACCES: (path) => `You do not have permission to use ${path}.`,
  EPERM: (path) => `You do not have permission to use ${path}.`,
};

/** The exit code for what the system cannot read or write, by the code that Node gives. */
const REFUSED_EXIT: Record<string, ExitCode> = {
  ENOENT: EXIT.notFound,
  EEXIST: EXIT.alreadyThere,
  EACCES: EXIT.denied,
  EPERM: EXIT.denied,
};

/** An error the system gave, with its code, and the path it is about when it is about one. */
const isSystemError = (error: Error): error is NodeJS.ErrnoException =>
  'code' in error && 'syscall' in error;

/**
 * Whether the system could not start a program because it is not there. Node names the call `spawn`
 * or `spawnSync`, then the program.
 */
const isMissingProgram = ({ code, syscall }: NodeJS.ErrnoException) =>
  code === 'ENOENT' && syscall?.startsWith('spawn') === true;

/** Whether a program is named by its path, so the system does not look for it on the PATH. */
const isPath = (program: string) => /[\\/]/.test(program);

/** What is wrong with the path or the program that a system error is about, as a sentence, or none for any other error. */
export function systemLine(error: Error): string | undefined {
  if (!isSystemError(error) || !error.path) {
    return undefined;
  }
  if (isMissingProgram(error) && !isPath(error.path)) {
    return `The program ${error.path} is not installed or not on the PATH.`;
  }
  return REFUSED[String(error.code)]?.(error.path);
}

/**
 * The exit code of a system error, or none for any other error. A program that is not there has
 * none, since the command line does not name it.
 */
export const systemExit = (error: Error): ExitCode | undefined =>
  isSystemError(error) && !isMissingProgram(error) ? REFUSED_EXIT[String(error.code)] : undefined;
