import type {
  ArgDef,
  ArgsDef,
  CommandContext,
  CommandDef,
  Resolvable,
  SubCommandsDef,
} from 'citty';
import type { ExitCode } from './exit-codes.ts';

/** What a command's `run` gives back: its exit code, or nothing when it did all it was told. */
export type CommandRun = ExitCode | void | Promise<ExitCode | void>;

/** The `run` of a command of a tool with any arguments and options. */
export type ToolRun = (context: CommandContext) => CommandRun;

/**
 * A command of a tool, with the types of its arguments and options: a citty command whose `run`
 * gives back its exit code, or nothing, and whose subcommands are commands of a tool too.
 */
export interface Command<T extends ArgsDef = ArgsDef> extends CommandDef<T> {
  /** The commands under this one, by name. */
  subCommands?: Resolvable<Commands>;
  /** Does the command, and gives back its exit code, or nothing when it did all it was told. */
  run?: (context: CommandContext<T>) => CommandRun;
}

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
export type ToolCommand = CittyCommand &
  Pick<Command, 'subCommands'> & {
    /**
     * Does the command, and gives back its exit code, or nothing when it did all that it was told.
     */
    run?: (context: never) => CommandRun;
  };

/** A tool's commands by name, each as it is, from a promise, or from a function that gives it. */
export type Commands = Record<string, Resolvable<ToolCommand>>;

/** A command of a tool, with the types of its arguments and options. */
export const defineCommand = <const T extends ArgsDef = ArgsDef>(def: Command<T>): Command<T> =>
  def;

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

/** The arguments and options that a command takes: none when it defines none. */
export const argsOf = async (command: CommandDef): Promise<ArgsDef> =>
  resolve<ArgsDef>(command.args ?? {});

/** Whether the command cannot run without the argument or option. */
export const isRequired = (arg: ArgDef) =>
  arg.type === 'positional' ? arg.required !== false && arg.default === undefined : arg.required;

/** How a command line writes an argument, in capitals, or an option, as its flags. */
export function written(key: string, arg: ArgDef): string {
  if (arg.type === 'positional') {
    return key.toUpperCase();
  }
  const alias = 'alias' in arg ? arg.alias : undefined;
  return [...[alias ?? []].flat().map((each) => `-${each}`), `--${key}`].join(', ');
}

/** How the help writes an argument or option: an argument in capitals, an option with its flags and the value it takes. */
export function formOf(key: string, arg: ArgDef): string {
  const flags = written(key, arg);
  return arg.type === 'boolean' || arg.type === 'positional'
    ? flags
    : `${flags} <${arg.valueHint ?? key}>`;
}

/** The words of a command line before `--`, after which nothing is an option. */
export function argsBeforeEnd(rawArgs: readonly string[]) {
  const end = rawArgs.indexOf('--');
  return end === -1 ? rawArgs : rawArgs.slice(0, end);
}
