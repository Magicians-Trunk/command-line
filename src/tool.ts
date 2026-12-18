import type { Resolvable } from 'citty';
import type { Commands, ToolCommand } from './commands.ts';
import type { ExitCode } from './exit-codes.ts';

/** One example: what it does, then the command line that does it. */
export type Example = readonly [about: string, line: string];

/** A help group: commands that the help of the tool lists together, under its title. */
export interface HelpGroup {
  title: string;
  commands: Commands;
  /**
   * Whether the help lists each command of a command group in it by its whole name, such as
   * `node add`, in place of the command group.
   */
  wholeNames?: boolean;
}

/** One of a tool's own errors: the exit code for it, and the arguments and options it is about. */
export interface ToolError {
  /** The class of the error. */
  type: abstract new (...args: never[]) => Error;
  exit: ExitCode;
  /** The keys, in the command's `args`, of the arguments and options whose usage shows what to give instead. */
  about?: readonly string[];
}

/** A tool with a command line: what it gives to its help and to its errors. */
export interface Tool {
  /** Its name on the command line. */
  name: string;
  /** What it does, in a sentence. */
  description: string;
  /** Its commands, in help groups, in the order its help lists them: the most used first. */
  groups: readonly HelpGroup[];
  /**
   * The tool's own command. A tool with no help groups is this one command, with its arguments,
   * options and `run`. Its `setup` and `cleanup` run around each command of the tool.
   */
  command?: ToolCommand;
  /** The examples that each command's help gives, by its whole command line. */
  examples: Readonly<Record<string, readonly Example[]>>;
  /**
   * Its own errors. The first whose class fits an error gives its exit code. A function gives them
   * only when a command stops on an error, so their modules load only then.
   */
  errors: Resolvable<readonly ToolError[]>;
  /** Where a person reports a bug in it. */
  bugs?: string;
  /**
   * Prints its version, when it has a `--version`, and gives back its exit code, or nothing when it
   * printed it.
   */
  tellVersion?: () => ExitCode | void;
}
