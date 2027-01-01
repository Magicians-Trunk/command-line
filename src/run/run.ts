/** Runs a tool's command line, as one command whose subcommands are those of its help groups. */
import { runCommand } from 'citty';
import type { ArgsDef, CommandDef } from 'citty';
import { missingInput, wrongArguments } from './arguments.ts';
import { argsOf } from '../commands/command-args.ts';
import { argsBeforeEnd, resolve } from '../commands/commands.ts';
import type { UsageError } from '../errors/errors.ts';
import { EXIT } from '../exit-codes/exit-codes.ts';
import type { ExitCode } from '../exit-codes/exit-codes.ts';
import { helpText, hidesCommands, toolHelp } from '../help/help.ts';
import { inputOf } from '../input/input.ts';
import type { HelpStream } from '../help/help.ts';
import { nearestSentence, ownValue } from '../nearest/nearest.ts';
import { unknownGroupOption, unknownOption } from './options.ts';
import { quietOnClosedPipe, stoppedOnClosedPipe } from '../output/output.ts';
import { tell, tellBug, tellJson, toldOf } from '../errors/told.ts';
import { asksJson, commandKeeping, ownErrors, OwnErrorsNotLoaded } from './tool-command.ts';
import type { Ended } from './tool-command.ts';
import type { Tool } from '../tool/tool.ts';
import { wrongWords } from './words.ts';

/**
 * A tool's whole command line, as one command: the tool's own command, with the commands of its
 * help groups under it.
 */
export const commandLine = (tool: Tool): CommandDef => commandKeeping(tool, { exit: EXIT.done });

/** A command line's name for a command that is not there: the commands above it, and the name. */
interface UnknownCommand {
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
  /** The words after its name. They start with `--` when its name comes after one. */
  rest: readonly string[];
  /** The words before the name of a command, by the command line of the command group they follow. */
  leading: { name: string; args: readonly string[] }[];
  /** A name the command line gives where `def`, a command group, has no command of that name. */
  unknown?: UnknownCommand | undefined;
}

/**
 * The place in `rest` of the name of a command, or -1. A command group takes no options of its own,
 * so the name is the first word that is not an option. Nothing after `--` is an option, so there the
 * name is the first word.
 */
function nameAt(rest: readonly string[]): number {
  const before = argsBeforeEnd(rest);
  const at = before.findIndex((arg) => !arg.startsWith('-'));
  const afterEnd = before.length + 1;
  return at === -1 && afterEnd < rest.length ? afterEnd : at;
}

/** The command `rawArgs` names, down its command groups. */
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
  for (;;) {
    const subCommands = await resolve(def.subCommands);
    const at = nameAt(rest);
    if (!subCommands || at === -1) {
      return { def, name: above, names, rest, leading };
    }
    const key = rest[at]!;
    const sub = ownValue(subCommands, key);
    if (!sub) {
      const unknown = { above, name: key, has: Object.keys(subCommands) };
      return { def, name: above, names, rest, leading, unknown };
    }
    const before = argsBeforeEnd(rest.slice(0, at));
    leading.push({ name: above, args: before });
    names.push(key);
    def = await resolve(sub);
    above = `${above} ${key}`;
    rest = [...(before.length < at ? ['--'] : []), ...rest.slice(at + 1)];
  }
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

/** The word that people try for the help of a tool. */
const HELP = 'help';

/** Says that a name is not a command, and what to use, or which command is nearest when one is near. */
function notACommand(
  { instead }: Pick<Tool, 'instead'>,
  { above, name, has }: UnknownCommand,
): string {
  const told = `${above} has no command ${name}.`;
  const use =
    ownValue(instead ?? {}, `${above} ${name}`) ??
    (name === HELP ? `For the help, use ${above} --help.` : undefined);
  if (use !== undefined) {
    return `${told} ${use}`;
  }
  return `${told}${nearestSentence('command', name, has)}`;
}

/** The words that a command line gives each command on the way to the one it names, and that one. */
const givenWords = ({ leading, rest }: Found): (readonly string[])[] => [
  ...leading.map(({ args }) => args),
  rest,
];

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
const optionBeforeCommand = (found: Found) =>
  givenWords(found)
    .slice(0, found.def.run ? -1 : undefined)
    .some((args) => args.some((arg) => arg.startsWith('-')));

/**
 * Tells the error that the command `name` stopped on, one of its tool's own errors or a bug, and
 * gives back its exit code. When the tool's own errors cannot load, it tells the error as a bug,
 * with what stopped the load. It tells nothing of a closed pipe, but the command did not reach its
 * end, so that is a failure.
 */
async function tellStopped(
  tool: Tool,
  name: string,
  error: unknown,
  json: boolean,
): Promise<ExitCode> {
  if (stoppedOnClosedPipe(error)) {
    return EXIT.failed;
  }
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
 * the tool does not have. A command group with no command, an absent argument or option, an option
 * with no value, and a word that no argument takes, are too. A command or a help that cannot load
 * what it needs is a bug. An error that the version function throws is told as the error of a
 * command is. When the program that reads the output stops early, the command goes on to its end and
 * keeps its exit code, and nothing is told.
 */
export async function runCommandLine(tool: Tool, rawArgs: readonly string[]): Promise<ExitCode> {
  quietOnClosedPipe();
  if (tool.tellVersion && asksVersion(rawArgs)) {
    try {
      return tool.tellVersion() ?? EXIT.done;
    } catch (error) {
      return tellStopped(tool, tool.name, error, false);
    }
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
 * with the schema of its input checks its values itself, when it runs.
 */
async function refusalAt(tool: Tool, found: Found, hides: boolean): Promise<Refusal | undefined> {
  const wrong = unknownLeading(tool, found, hides);
  if (wrong) {
    return { name: wrong.group, message: wrong.message };
  }
  if (!found.def.run) {
    return { name: found.name, message: `${found.name} needs a command.`, showsHelp: true };
  }
  const args = await argsOf(found.def);
  const error =
    unknownOption(found.name, found.rest, args, tool.instead) ??
    wrongWords(found, args, found.def) ??
    (inputOf(found.def) ? undefined : wrongArguments(found, args));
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
    return notACommand(tool, found.unknown);
  }
  if (givenWords(found).some(asksHelp)) {
    return undefined;
  }
  const hides = optionBeforeCommand(found) && (await hidesCommands(command));
  const refusal = await refusalAt(tool, found, hides);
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
  const command = commandKeeping(tool, ended);
  const found = await commandAt(command, tool.name, rawArgs);
  const given = givenWords(found);
  const json = given.some(asksJson);
  if (found.unknown) {
    return tellNoCommand(found.name, notACommand(tool, found.unknown), json);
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
  const refusal = await refusalAt(tool, found, hides);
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
