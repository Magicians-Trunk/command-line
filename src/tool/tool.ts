import type { Resolvable } from 'citty';
import type { Commands, ToolCommand } from '../commands/commands.ts';
import type { ExitCode } from '../exit-codes/exit-codes.ts';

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

/** What each tool gives to its help and to its errors. */
export interface ToolAbout {
  /** Its name on the command line. */
  name: string;
  /** What it does, in a sentence. */
  description: string;
  /** The examples that each command's help gives, by its whole command line. */
  examples: Readonly<Record<string, readonly Example[]>>;
  /**
   * Its own errors. The first whose class fits an error gives its exit code. A `TypeError`,
   * `RangeError`, `ReferenceError` or `SyntaxError` fits only a class that extends that built-in
   * class. A function gives them only when a command stops on an error, so their modules load only
   * then.
   */
  errors: Resolvable<readonly ToolError[]>;
  /**
   * What to use in place of a command or an option that people try and the tool does not have, as a
   * sentence. Each is by its command line, such as `notes list` or `notes open --name`.
   */
  instead?: Readonly<Record<string, string>>;
  /** Where a person reports a bug in it. */
  bugs?: string;
  /**
   * Prints its version, when it has a `--version`, and gives back its exit code, or nothing when it
   * printed it.
   */
  tellVersion?: () => ExitCode | void;
}

/** A tool that is one command. */
export interface OneCommandTool extends ToolAbout {
  groups: readonly [];
  /**
   * The tool's own command, with its arguments, options and `run`. It has no commands under it: the
   * commands of a tool go in its help groups.
   */
  command?: ToolCommand & { subCommands?: never };
}

/** A tool with commands in help groups. */
export interface GroupedTool extends ToolAbout {
  /** Its commands, in help groups, in the order its help lists them: the most used first. */
  groups: readonly HelpGroup[];
  /**
   * The tool's own command, which has no `run` and no commands under it. Its `setup` and `cleanup`
   * run around each command of the tool.
   */
  command?: ToolCommand & { run?: never; subCommands?: never };
}

/** A tool with a command line: one command, or commands in help groups, and never both. */
export type Tool = OneCommandTool | GroupedTool;
