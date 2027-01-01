/** A tool's whole command line as one citty command, whose run keeps its exit code. */
import { parseArgs } from 'citty';
import type { ArgsDef, CommandContext, CommandDef, SubCommandsDef } from 'citty';
import { typed, unchecked } from './arguments.ts';
import { argsOf } from '../commands/command-args.ts';
import { inputOf } from '../input/input.ts';
import { argsBeforeEnd, resolve, runOf } from '../commands/commands.ts';
import type { Commands, ToolCommand, ToolRun } from '../commands/commands.ts';
import { EXIT } from '../exit-codes/exit-codes.ts';
import type { ExitCode } from '../exit-codes/exit-codes.ts';
import { unknownOption } from './options.ts';
import { stoppedOnClosedPipe } from '../output/output.ts';
import { tell, toldOf } from '../errors/told.ts';
import type { Tool, ToolError } from '../tool/tool.ts';
import { wrongWords } from './words.ts';

/** What citty runs for a command. */
type CittyRun = NonNullable<CommandDef['run']>;

/**
 * Where one run of a tool's command line keeps the exit code its command ends with. Each run has
 * its own, so a command that goes on after its run ends never sets the exit code of another run.
 */
export interface Ended {
  exit: ExitCode;
}

/**
 * Whether a command line asks for its output, and its errors, as JSON. It reads `--json` as the
 * parser does: the last one counts, `--json=false` turns it off, and so does `--no-json` anywhere.
 */
export function asksJson(rawArgs: readonly string[]): boolean {
  const words = argsBeforeEnd(rawArgs);
  const last = words.findLast((word) => word === '--json' || word.startsWith('--json='));
  return last !== undefined && last !== '--json=false' && !words.includes('--no-json');
}

/**
 * The tool's own errors could not load, so it tells `told`, the error it was to tell, as a bug, with
 * what stopped the load.
 */
export class OwnErrorsNotLoaded extends AggregateError {
  constructor(tool: Tool, told: unknown, failure: unknown) {
    super(
      [told, failure],
      `${tool.name} could not load its own errors, so it tells this error as a bug.`,
    );
    this.name = 'OwnErrorsNotLoaded';
  }
}

/** The tool's own errors, to tell `told` with. When they cannot load, that is a bug. */
export async function ownErrors(tool: Tool, told: unknown): Promise<readonly ToolError[]> {
  try {
    return await resolve(tool.errors);
  } catch (failure) {
    throw new OwnErrorsNotLoaded(tool, told, failure);
  }
}

/** Whether a command line turns off questions. */
const asksNoInput = (rawArgs: readonly string[]) => argsBeforeEnd(rawArgs).includes('--no-input');

/**
 * The context of a command, with `--no-input` read as the option `no-input`. The parser reads it as
 * `input: false` too, which would give a command's own `input` a value that nobody gave.
 */
function withNoInput(context: CommandContext, args: ArgsDef): CommandContext {
  if (!asksNoInput(context.rawArgs)) {
    return context;
  }
  const end = argsBeforeEnd(context.rawArgs).length;
  const rawArgs = context.rawArgs.filter((arg, at) => at >= end || arg !== '--no-input');
  return { ...context, args: Object.assign(parseArgs(rawArgs, args), { 'no-input': true }) };
}

/**
 * The `run` of the command `name`, which refuses a wrong option and a word it does not take. It
 * tells a wrong command line as usage, and anything else it cannot do in one line with where its
 * help is. Both go to stderr. It keeps the exit code in `ended`: the one that `run` gives back, or
 * the one for what went wrong. A bug, and a stop on a closed pipe, go on to its caller.
 */
function guarded(tool: Tool, name: string, def: CommandDef, run: ToolRun, ended: Ended): CittyRun {
  return async (context) => {
    const args = await argsOf(def);
    try {
      const wrong =
        unknownOption(name, context.rawArgs, args, tool.instead) ??
        wrongWords({ name, rest: context.rawArgs }, args, def);
      if (wrong) {
        throw wrong;
      }
      ended.exit = (await run(withNoInput(context, args))) ?? EXIT.done;
    } catch (error) {
      const told = stoppedOnClosedPipe(error)
        ? undefined
        : toldOf(error, args, await ownErrors(tool, error));
      if (told === undefined) {
        throw error;
      }
      ended.exit = tell(name, told, asksJson(context.rawArgs));
    }
  };
}

/**
 * `command` as the parser reads it, where an option with no `type` is a text option. The schema of a
 * command's input alone decides what the command requires and which values it takes. So for a
 * command with one, the parser requires nothing and checks no value.
 */
function asParsed<Def extends ToolCommand>(command: Def): Def {
  const read = inputOf(command) ? unchecked : typed;
  return { ...command, args: async () => read(await argsOf(command)) };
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
        const def = asParsed(await resolve(sub));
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
 * help groups under it. A tool that has no commands and no `run` gets an empty list of commands, so
 * a name in its command line is a wrong command. A run of it keeps the exit code of its command in
 * `ended`.
 */
export function commandKeeping(tool: Tool, ended: Ended): CommandDef {
  const { groups, name, description } = tool;
  const command = asParsed(tool.command ?? {});
  const run = runOf(command);
  return {
    ...command,
    meta: { name, description },
    ...((groups.length > 0 || !run) && {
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
