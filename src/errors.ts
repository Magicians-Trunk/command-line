import type { ArgsDef } from 'citty';
import { formOf, written } from './commands.ts';
import { EXIT, EXIT_NAMES } from './exit-codes.ts';
import type { ExitCode } from './exit-codes.ts';
import type { Tool, ToolError } from './tool.ts';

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
 * The line that tells an error, or none for a bug, which stops as its code threw it, with its stack
 * trace. For what the tool and its command line refuse, it is their own message. For a path that
 * the system cannot read or write, it is the path and what is wrong with it. A bug is what JavaScript itself throws
 * for code that is wrong: a `TypeError`, `RangeError`, `ReferenceError` or `SyntaxError`. A thrown
 * value that is not an error is a bug too.
 */
export function toldLine(error: unknown): string | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }
  const bugs = [TypeError, RangeError, ReferenceError, SyntaxError];
  if (bugs.some((bug) => error instanceof bug)) {
    return undefined;
  }
  if (isSystemError(error)) {
    const refused = REFUSED[String(error.code)];
    if (refused && error.path) {
      return refused(error.path);
    }
  }
  return error.message;
}

/** The exit code for an error that `toldLine` tells: what the system cannot read or write, or a failure. */
export function exitOf(error: Error): ExitCode {
  if (isSystemError(error)) {
    return REFUSED_EXIT[String(error.code)] ?? EXIT.failed;
  }
  return EXIT.failed;
}

/** What a command tells of an error on stderr: its exit code, what was wrong, and the usage. */
export interface Told {
  exit: ExitCode;
  message: string;
  /**
   * The arguments and options it is about: each as a command line writes it, its description, and
   * its line in the usage under the error. An option with no description has its line as the help
   * writes it, with the value it takes.
   */
  forms: [form: string, description: string, line: string][];
}

/**
 * Tells an error on stderr as one line of JSON, with a hint of what to do next, and gives back its
 * exit code.
 */
export function tellJson({ exit, message, forms }: Told, hint: string): ExitCode {
  const error = {
    error: EXIT_NAMES[exit],
    message,
    arguments: forms.map(([form]) => form),
    hint,
  };
  process.stderr.write(`${JSON.stringify(error)}\n`);
  return exit;
}

/**
 * Tells an error on stderr, and gives back its exit code. With `json`, it is one line of JSON.
 * Otherwise, it is what was wrong, the usage of the arguments and options it is about, and where
 * the command's help is.
 */
export function tell(command: string, told: Told, json: boolean): ExitCode {
  const hint = `Run ${command} --help to see its arguments and options.`;
  if (json) {
    return tellJson(told, hint);
  }
  const { exit, message, forms } = told;
  const usage = forms.map(([, , line]) => `  ${line}\n`).join('');
  process.stderr.write(`${message}\n\n${usage}${usage ? '\n' : ''}${hint}\n`);
  return exit;
}

/** The exit code of an error the tool knows, and the arguments and options it is about, or none. */
function known(error: unknown, own: readonly ToolError[]): Omit<ToolError, 'type'> | undefined {
  return error instanceof UsageError ? error : own.find(({ type }) => error instanceof type);
}

/**
 * What to tell of an error a command stopped on, or none for a bug. A wrong command line, or one
 * of the tool's `own` errors, has the usage of the arguments and options it is about.
 */
export function toldOf(
  error: unknown,
  args: ArgsDef,
  own: readonly ToolError[] = [],
): Told | undefined {
  const message = toldLine(error);
  if (message === undefined || !(error instanceof Error)) {
    return undefined;
  }
  const { exit, about = [] } = known(error, own) ?? { exit: exitOf(error) };
  const forms = about.flatMap((key): Told['forms'] => {
    const arg = args[key];
    if (!arg) {
      return [];
    }
    const form = written(key, arg);
    const { description = '' } = arg;
    return [[form, description, description ? `${form}  ${description}` : formOf(key, arg)]];
  });
  return { exit, message, forms };
}

/** A bug's stack trace, then the trace of each error that it holds, when it holds some. */
function traceOf(error: unknown): string {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const own = error.stack ?? error.message;
  if (!(error instanceof AggregateError)) {
    return own;
  }
  return [own, ...error.errors.map(traceOf)].join('\n\n');
}

/**
 * Says that a bug stopped the command, with its stack trace, and where to report it when the tool
 * has an address, and gives back the exit code of a failure. In JSON, the stack trace is the
 * message.
 */
export function tellBug({ name, bugs }: Tool, error: unknown, json: boolean): ExitCode {
  const trace = traceOf(error);
  const where = json ? 'the message' : 'the text above';
  const report = bugs
    ? ` Report it at ${bugs}. Give the command line and ${where} in the report.`
    : '';
  const hint = `This is a bug in ${name}.${report}`;
  if (json) {
    return tellJson({ exit: EXIT.failed, message: trace, forms: [] }, hint);
  }
  process.stderr.write(`${trace}\n\n${hint}\n`);
  return EXIT.failed;
}
