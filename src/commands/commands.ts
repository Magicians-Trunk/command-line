import type {
  ArgDef,
  ArgsDef,
  CommandContext,
  CommandDef,
  CommandMeta,
  Resolvable,
  SubCommandsDef,
} from 'citty';
import type { ExitCode } from '../exit-codes/exit-codes.ts';

/** What a command's `run` gives back: its exit code, or nothing when it did all it was told. */
export type CommandRun = ExitCode | void | Promise<ExitCode | void>;

/** The `run` of a command of a tool with any arguments and options. */
export type ToolRun = (context: CommandContext) => CommandRun;

/**
 * What a command says of itself, such as its description. It leaves out citty's `alias`, since a
 * command line finds a command only by its name.
 */
export type ToolMeta = Omit<CommandMeta, 'alias'>;

/** The part of a command that says what it is. */
export interface CommandSays {
  /** What the command says of itself. */
  meta?: Resolvable<ToolMeta>;
}

/** The part of a command that runs. It has no commands under it. */
export interface RunPart<Run> {
  /** Does the command, and gives back its exit code, or nothing when it did all it was told. */
  run?: Run;
  /**
   * Whether the command takes more words than its arguments, such as a list of files, or the
   * options of another program after `--`. Its `run` reads each word in `args._`, and checks them.
   * Any other command refuses a word that no argument takes.
   */
  takesMoreWords?: boolean;
  subCommands?: never;
}

/** The part of a command group that holds its commands. It has no `run`. */
export interface GroupPart {
  /** The commands under this one, by name. */
  subCommands: Resolvable<Commands>;
  run?: never;
}

/**
 * What a command and a command group share, from citty. It leaves out citty's `default`, since a
 * command group with no command is a usage error.
 */
export type CommandBase<T extends ArgsDef = ArgsDef> = Omit<
  CommandDef<T>,
  'meta' | 'default' | 'subCommands' | 'run'
> &
  CommandSays;

/** A command that runs, with the types of its arguments and options. */
export type RunnableCommand<T extends ArgsDef = ArgsDef> = CommandBase<T> &
  RunPart<(context: CommandContext<T>) => CommandRun>;

/** A command group: its subcommands are commands of a tool too. */
export type CommandGroup<T extends ArgsDef = ArgsDef> = CommandBase<T> & GroupPart;

/**
 * A command of a tool, with the types of its arguments and options: a citty command whose `run`
 * gives back its exit code, or nothing, or a command group. It is never both.
 */
export type Command<T extends ArgsDef = ArgsDef> = RunnableCommand<T> | CommandGroup<T>;

/**
 * A command with any arguments and options, as citty takes it under another command.
 *
 * @public
 */
export type CittyCommand = Exclude<
  SubCommandsDef[string],
  PromiseLike<unknown> | ((...args: never[]) => unknown)
>;

/**
 * A command of a tool with any arguments and options. It is the command itself, not a function or
 * a promise that gives it. Its `run` gives back its exit code, or nothing. The type of its `run`
 * takes any context, so a command with arguments and options of its own is one too.
 */
export type ToolCommand = Omit<CittyCommand, 'meta' | 'default' | 'subCommands'> &
  CommandSays &
  (RunPart<(context: never) => CommandRun> | GroupPart);

/** A tool's commands by name, each as it is, from a promise, or from a function that gives it. */
export interface Commands {
  [name: string]: Resolvable<ToolCommand>;
}

/** A command that runs, with the types of its arguments and options. */
export function defineCommand<const T extends ArgsDef = ArgsDef>(
  def: RunnableCommand<T>,
): RunnableCommand<T>;
/** A command group, with the types of its arguments and options. */
export function defineCommand<const T extends ArgsDef = ArgsDef>(
  def: CommandGroup<T>,
): CommandGroup<T>;
export function defineCommand<const T extends ArgsDef = ArgsDef>(def: Command<T>): Command<T> {
  return def;
}

/**
 * The `run` of `command`, to call with any context. Each command's `run` was checked against
 * {@link CommandRun} where the command was made, so what it gives back is one.
 */
export const runOf = (command: ToolCommand): ToolRun | undefined => command.run;

const isLazy = <T>(value: Resolvable<T>): value is (() => T) | (() => Promise<T>) =>
  typeof value === 'function';

/** A value citty takes as it is, from a promise, or from a function that gives it lazily. */
export const resolve = async <T>(value: Resolvable<T>): Promise<T> =>
  isLazy(value) ? value() : value;

/**
 * The commands of a module, each loaded only when a command line runs it or a help lists it. So
 * a command line reads only the modules of the command it runs. `names` has each command of the
 * module that `load` imports, and no other: the type checks it. `load` runs once.
 */
export function lazyCommands<Loaded extends Commands>(
  names: NoInfer<Record<keyof Loaded & string, true>>,
  load: () => Promise<Loaded>,
): Commands {
  let loaded: Promise<Loaded> | undefined;
  return Object.fromEntries(
    Object.keys(names).map((name) => [
      name,
      async () => resolve((await (loaded ??= load()))[name]!),
    ]),
  );
}

/** How a command line writes an argument, in capitals, or an option, as its flags. */
export function written(key: string, arg: ArgDef): string {
  if (arg.type === 'positional') {
    return key.toUpperCase();
  }
  const alias = 'alias' in arg ? arg.alias : undefined;
  return [...[alias ?? []].flat().map((each) => `-${each}`), `--${key}`].join(', ');
}

/** The words of a command line before `--`, after which nothing is an option. */
export function argsBeforeEnd(rawArgs: readonly string[]) {
  const end = rawArgs.indexOf('--');
  return end === -1 ? rawArgs : rawArgs.slice(0, end);
}
