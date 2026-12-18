/** Runs a tool's command line, as one command whose subcommands are those of its help groups. */
import { runCommand } from 'citty';
import type { ArgsDef, CommandDef, SubCommandsDef } from 'citty';
import { missingInput, wrongArguments } from './arguments.ts';
import { argsBeforeEnd, argsOf, resolve, runOf } from './commands.ts';
import type { Commands, ToolCommand, ToolRun } from './commands.ts';
import { tell, tellBug, tellJson, toldOf } from './errors.ts';
import type { UsageError } from './errors.ts';
import { EXIT } from './exit-codes.ts';
import type { ExitCode } from './exit-codes.ts';
import { helpText, hidesCommands, toolHelp } from './help.ts';
import { inputOf } from './input.ts';
import type { HelpStream } from './help.ts';
import { nearest } from './nearest.ts';
import { unknownGroupOption, unknownOption } from './options.ts';
import { withNoInput } from './questions.ts';
import type { Tool, ToolError } from './tool.ts';

/** What citty runs for a command. */
type CittyRun = NonNullable<CommandDef['run']>;

/**
 * Where one run of a tool's command line keeps the exit code its command ends with. Each run has
 * its own, so a command that goes on after its run ends never sets the exit code of another run.
 */
export interface Ended {
  exit: ExitCode;
}

/** Whether a command line asks for its output, and its errors, as JSON. */
const asksJson = (rawArgs: readonly string[]) => argsBeforeEnd(rawArgs).includes('--json');

/**
 * The tool's own errors could not load, so it tells `told`, the error it was to tell, as a bug, with
 * what stopped the load.
 */
class OwnErrorsNotLoaded extends AggregateError {
  constructor(tool: Tool, told: unknown, failure: unknown) {
    super(
      [told, failure],
      `${tool.name} could not load its own errors, so it tells this error as a bug.`,
    );
    this.name = 'OwnErrorsNotLoaded';
  }
}

/** The tool's own errors, to tell `told` with. When they cannot load, that is a bug. */
async function ownErrors(tool: Tool, told: unknown): Promise<readonly ToolError[]> {
  try {
    return await resolve(tool.errors);
  } catch (failure) {
    throw new OwnErrorsNotLoaded(tool, told, failure);
  }
}

/**
 * The `run` of the command `name`, which refuses an option it does not take. It tells a wrong
 * command line as usage, and anything else it cannot do in one line with where its help is. Both
 * go to stderr. It keeps the exit code in `ended`: the one that `run` gives back, or the one for
 * what went wrong. A bug goes on to its caller.
 */
function guarded(tool: Tool, name: string, def: CommandDef, run: ToolRun, ended: Ended): CittyRun {
  return async (context) => {
    const args = await argsOf(def);
    try {
      const unknown = unknownOption(name, context.rawArgs, args);
      if (unknown) {
        throw unknown;
      }
      ended.exit = (await run(withNoInput(context, args))) ?? EXIT.done;
    } catch (error) {
      const told = toldOf(error, args, await ownErrors(tool, error));
      if (told === undefined) {
        throw error;
      }
      ended.exit = tell(name, told, asksJson(context.rawArgs));
    }
  };
}

/**
 * Names each command by its whole command line, `above` and its own name, so its usage says how to
 * run it. The `run` of each command is {@link guarded}. Each command names its subcommands under it.
 * A command loads only when a command line or a help reaches it.
 */
function named(tool: Tool, commands: Commands, above: string, ended: Ended): SubCommandsDef {
  return Object.fromEntries(
    Object.entries(commands).map(([key, sub]) => [
      key,
      async (): Promise<CommandDef> => {
        const command = `${above} ${key}`;
        const def: ToolCommand = await resolve(sub);
        const meta = { ...(await resolve(def.meta)), name: command };
        const subCommands = await resolve(def.subCommands);
        const run = runOf(def);
        return {
          ...def,
          meta,
          ...(subCommands && { subCommands: named(tool, subCommands, command, ended) }),
          ...(run && { run: guarded(tool, command, def, run, ended) }),
        };
      },
    ]),
  );
}

/**
 * A tool's whole command line, as one command: the tool's own command, with the commands of its
 * help groups under it. A run of it keeps the exit code of its command in `ended`.
 */
export function commandLine(tool: Tool, ended: Ended = { exit: EXIT.done }): CommandDef {
  const { command = {}, groups, name, description } = tool;
  const run = runOf(command);
  return {
    ...command,
    meta: { name, description },
    ...(groups.length > 0 && {
      subCommands: named(
        tool,
        Object.fromEntries(groups.flatMap(({ commands }) => Object.entries(commands))),
        name,
        ended,
      ),
    }),
    ...(run && { run: guarded(tool, name, command, run, ended) }),
  };
}

/** A command line's name for a command that is not there: the commands above it, and the name. */
export interface UnknownCommand {
  above: string;
  name: string;
  /** The commands that `above` has. */
  has: string[];
}

/** The command a command line names, down its command groups: its definition and its own words. */
interface Found {
  def: CommandDef;
  /** Its whole command line, such as `scriv-tools format set`. */
  name: string;
  /** The name of each command on the way to it, from the tool down. */
  names: readonly string[];
  /** The words after its name. */
  rest: readonly string[];
  /** Whether a command on the way to it, the tool and the command included, has a setup. */
  setUp: boolean;
  /** The words before the name of a command, by the command line of the command group they follow. */
  leading: { name: string; args: readonly string[] }[];
  /** A name the command line gives where `def`, a command group, has no command of that name. */
  unknown?: UnknownCommand | undefined;
}

/**
 * The command `rawArgs` names, down its command groups. A command group takes no options of its
 * own, so its command is its first word that is not an option.
 */
async function commandAt(
  command: CommandDef,
  name: string,
  rawArgs: readonly string[],
): Promise<Found> {
  let def = command;
  let above = name;
  let rest = rawArgs;
  const leading: Found['leading'] = [];
  const names: string[] = [];
  let setUp = command.setup !== undefined;
  for (;;) {
    const subCommands = await resolve(def.subCommands);
    const at = rest.findIndex((arg) => !arg.startsWith('-'));
    if (!subCommands || at === -1) {
      return { def, name: above, names, rest, leading, setUp };
    }
    const key = rest[at]!;
    const sub = subCommands[key];
    if (!sub) {
      const unknown = { above, name: key, has: Object.keys(subCommands) };
      return { def, name: above, names, rest, leading, setUp, unknown };
    }
    leading.push({ name: above, args: rest.slice(0, at) });
    names.push(key);
    def = await resolve(sub);
    setUp ||= def.setup !== undefined;
    above = `${above} ${key}`;
    rest = rest.slice(at + 1);
  }
}

/**
 * The command `rawArgs` names that the tool does not have, down its command groups, or nothing when
 * every name is there.
 */
export async function unknownCommand(
  tool: Tool,
  rawArgs: readonly string[],
): Promise<UnknownCommand | undefined> {
  return (await commandAt(commandLine(tool), tool.name, rawArgs)).unknown;
}

/**
 * Tells a command line that is wrong at the name of a command or before it, and gives back the
 * exit code of a usage error. It is `message`, then where the help lists the commands of `above`,
 * or `help` when there is one. With `json`, it is one line of JSON.
 */
function tellNoCommand(above: string, message: string, json: boolean, help?: string): ExitCode {
  const hint = `Run ${above} --help to see its commands.`;
  if (json) {
    return tellJson({ exit: EXIT.usage, message, forms: [] }, hint);
  }
  process.stderr.write(help === undefined ? `${message}\n${hint}\n` : `${message}\n\n${help}`);
  return EXIT.usage;
}

/** Says that a name is not a command, and which command is nearest, when one is near. */
function notACommand({ above, name, has }: UnknownCommand): string {
  const near = nearest(name, has);
  return `${above} has no command ${name}.${near ? ` The nearest command is ${near}.` : ''}`;
}

/** Whether a command line asks only for the tool's version. */
const asksVersion = (rawArgs: readonly string[]) =>
  rawArgs.length === 1 && rawArgs[0] === '--version';

/** Whether a command line asks for help. */
const asksHelp = (rawArgs: readonly string[]) =>
  argsBeforeEnd(rawArgs).some((arg) => arg === '--help' || arg === '-h');

/**
 * The tool or command group that does not have an option before the name of a command, and what to
 * say of the first one. Where no command follows, `--json` only says how to tell the error. A tool
 * that `hides` a command takes `--all` before the name of a command.
 */
function unknownLeading(tool: Tool, { def, name, rest, leading }: Found, hides: boolean) {
  const own = (group: string) => [
    'help',
    ...(tool.tellVersion && group === tool.name ? ['version'] : []),
    ...(hides ? ['all'] : []),
  ];
  const last = def.run ? [] : [{ name, args: rest, options: [...own(name), 'json'] }];
  for (const { name: group, args, options } of [
    ...leading.map((each) => ({ ...each, options: own(each.name) })),
    ...last,
  ]) {
    const message = unknownGroupOption(group, args, options);
    if (message !== undefined) {
      return { group, message };
    }
  }
  return undefined;
}

/**
 * Whether a command line gives an option before the name of a command, or to a command group that
 * runs nothing.
 */
const optionBeforeCommand = ({ def, rest, leading }: Found) =>
  [...leading.map(({ args }) => args), ...(def.run ? [] : [rest])].some((args) =>
    args.some((arg) => arg.startsWith('-')),
  );

/**
 * Tells the error that the command `name` stopped on, one of its tool's own errors or a bug, and
 * gives back its exit code. When the tool's own errors cannot load, it tells the error as a bug,
 * with what stopped the load.
 */
async function tellStopped(
  tool: Tool,
  name: string,
  error: unknown,
  json: boolean,
): Promise<ExitCode> {
  try {
    const own = error instanceof OwnErrorsNotLoaded ? undefined : await ownErrors(tool, error);
    const told = own && toldOf(error, {}, own);
    if (told) {
      return tell(name, told, json);
    }
    return tellBug(tool, error, json);
  } catch (notLoaded) {
    return tellBug(tool, notLoaded, json);
  }
}

/**
 * Runs a tool's command line `rawArgs`: the version, a command's help, or the command. It gives
 * back the exit code of the run, and sets no exit code of the process: only the tool's bin does
 * that. These are usage errors: a command that is not there, and an option before its name that
 * the tool does not have. A command group with no command, and an absent argument or option, are
 * too. A command or a help that cannot load what it needs is a bug.
 */
export async function runCommandLine(tool: Tool, rawArgs: readonly string[]): Promise<ExitCode> {
  if (tool.tellVersion && asksVersion(rawArgs)) {
    return tool.tellVersion() ?? EXIT.done;
  }
  try {
    return await runFound(tool, rawArgs);
  } catch (notLoaded) {
    return tellBug(tool, notLoaded, asksJson(rawArgs));
  }
}

/** Why a command line cannot run, as its command line tells it: about which command, and what to say. */
interface Refusal {
  /** The command line of the command or command group that the error is about. */
  name: string;
  message: string;
  /** Whether the help of the command group follows the message, since it names no command. */
  showsHelp?: true;
  /** A wrong argument or option of a command, with that command's arguments and options. */
  usage?: { error: UsageError; args: ArgsDef };
}

/**
 * Why the command that `found` names cannot run, or nothing when it can: an option before the name
 * of a command, a command group with no command, or an argument or option that is wrong. A command
 * with the schema of its input checks its values itself, when it runs. `checkOptions` checks that the
 * command takes each option. A command with no setup on the way checks that itself, when it runs.
 */
async function refusalAt(
  tool: Tool,
  found: Found,
  hides: boolean,
  checkOptions: boolean,
): Promise<Refusal | undefined> {
  const wrong = unknownLeading(tool, found, hides);
  if (wrong) {
    return { name: wrong.group, message: wrong.message };
  }
  if (!found.def.run) {
    return { name: found.name, message: `${found.name} needs a command.`, showsHelp: true };
  }
  const args = await argsOf(found.def);
  const wrongOption = checkOptions ? unknownOption(found.name, found.rest, args) : undefined;
  const error = wrongOption ?? (inputOf(found.def) ? undefined : wrongArguments(found, args));
  return error && { name: found.name, message: error.message, usage: { error, args } };
}

/**
 * What a tool's command line `rawArgs` says when it stops before its command runs, or nothing when
 * the command runs, or when `rawArgs` asks for the version or a help. It runs nothing. For a command
 * with the schema of its input, it also names each value that the schema requires and the command
 * line does not give. A check of a command line in a document, such as an agent's skill, can use it.
 */
export async function usageErrorOf(
  tool: Tool,
  rawArgs: readonly string[],
): Promise<string | undefined> {
  if (tool.tellVersion && asksVersion(rawArgs)) {
    return undefined;
  }
  const command = commandLine(tool);
  const found = await commandAt(command, tool.name, rawArgs);
  if (found.unknown) {
    return notACommand(found.unknown);
  }
  const given = [...found.leading.map(({ args }) => args), found.rest];
  if (given.some(asksHelp)) {
    return undefined;
  }
  const hides = optionBeforeCommand(found) && (await hidesCommands(command));
  const refusal = await refusalAt(tool, found, hides, true);
  if (refusal) {
    return refusal.message;
  }
  const schema = inputOf(found.def);
  return schema && missingInput(found, await argsOf(found.def), schema);
}

/**
 * Runs the command, or tells the help or usage error, that `rawArgs` names, and gives back the
 * exit code. It throws only when a command, or its help, cannot load.
 */
async function runFound(tool: Tool, rawArgs: readonly string[]): Promise<ExitCode> {
  const ended: Ended = { exit: EXIT.done };
  const command = commandLine(tool, ended);
  const found = await commandAt(command, tool.name, rawArgs);
  const given = [...found.leading.map(({ args }) => args), found.rest];
  const json = given.some(asksJson);
  if (found.unknown) {
    return tellNoCommand(found.name, notACommand(found.unknown), json);
  }
  const asked = given.some(asksHelp);
  // Only a help, and an option before the name of a command, read every command for a hidden one.
  const hides = (asked || optionBeforeCommand(found)) && (await hidesCommands(command));
  const all = hides && given.some((args) => argsBeforeEnd(args).includes('--all'));
  const help = (stream: HelpStream) =>
    found.def === command ? toolHelp(tool, stream, all) : helpText(tool, found.def, stream, all);
  if (asked) {
    process.stdout.write(await help(process.stdout));
    return EXIT.done;
  }
  // These checks come before any setup runs.
  const refusal = await refusalAt(tool, found, hides, found.setUp);
  if (refusal?.usage) {
    return tell(refusal.name, toldOf(refusal.usage.error, refusal.usage.args)!, json);
  }
  if (refusal) {
    const usage = refusal.showsHelp ? await help(process.stderr) : undefined;
    return tellNoCommand(refusal.name, refusal.message, json, usage);
  }
  try {
    // The command runs from the tool down, so that the setup and cleanup of each command on the way
    // run too.
    await runCommand(command, { rawArgs: [...found.names, ...found.rest] });
    return ended.exit;
  } catch (error) {
    return tellStopped(tool, found.name, error, json);
  }
}
