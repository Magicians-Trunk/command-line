/** What a command line tells of an error on stderr. */
import type { ArgsDef } from 'citty';
import { formOf } from '../commands/command-args.ts';
import { written } from '../commands/commands.ts';
import { exitOf, UsageError } from './errors.ts';
import { EXIT } from '../exit-codes/exit-codes.ts';
import type { ExitCode } from '../exit-codes/exit-codes.ts';
import { ownValue } from '../nearest/nearest.ts';
import { systemLine } from './system-errors.ts';
import type { Tool, ToolError } from '../tool/tool.ts';

/** The classes of what JavaScript itself throws for code that is wrong. */
const BUGS = [TypeError, RangeError, ReferenceError, SyntaxError];

/** The built-in bug class that an error is of, or none. */
const bugClassOf = (error: unknown) => BUGS.find((bug) => error instanceof bug);

/**
 * The line that tells an error, or none for a bug, which stops as its code threw it, with its stack
 * trace. For what the tool and its command line refuse, it is their own message. For a path that the
 * system cannot read or write, or a program that it cannot start, it is what is wrong with it. A bug
 * is what JavaScript itself throws for code that is wrong: a `TypeError`, `RangeError`,
 * `ReferenceError` or `SyntaxError`. An error is not a bug when it fits a class of the tool's `own`
 * errors that extends one of these four. A thrown value that is not an error is a bug too.
 */
export function toldLine(error: unknown, own: readonly ToolError[]): string | undefined {
  if (!(error instanceof Error)) {
    return undefined;
  }
  if (bugClassOf(error) && !known(error, own)) {
    return undefined;
  }
  return systemLine(error) ?? error.message;
}

/** The stable name that `--json` gives each exit code in an error on stderr. */
const EXIT_NAMES: Record<ExitCode, string> = {
  0: 'done',
  1: 'failed',
  2: 'usage_error',
  3: 'not_found',
  4: 'permission_denied',
  5: 'conflict',
  6: 'difference',
  7: 'already_exists',
};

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

/**
 * The exit code of an error the tool knows, and the arguments and options it is about, or none. A
 * listed class fits an error of a built-in bug class only when it extends that bug class.
 */
function known(error: unknown, own: readonly ToolError[]): Omit<ToolError, 'type'> | undefined {
  if (error instanceof UsageError) {
    return error;
  }
  const bug = bugClassOf(error);
  return own.find(({ type }) => error instanceof type && (!bug || type.prototype instanceof bug));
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
  const message = toldLine(error, own);
  if (message === undefined || !(error instanceof Error)) {
    return undefined;
  }
  const { exit, about = [] } = known(error, own) ?? { exit: exitOf(error) };
  const forms = about.flatMap((key): Told['forms'] => {
    const arg = ownValue(args, key);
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
