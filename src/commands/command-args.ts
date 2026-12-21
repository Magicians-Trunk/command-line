/** The arguments and options of a command, as the help and the checks of a command line read them. */
import type { ArgDef, ArgsDef, CommandDef } from 'citty';
import { resolve, written } from './commands.ts';
import { inputOf, requires } from '../input/input.ts';

/** The one name that an option cannot have: citty's parser drops the value of an option of this name. */
const droppedName = '__proto__';

/**
 * The arguments and options that a command takes: none when it defines none. It throws a
 * `TypeError`, a bug in the tool, when the command has an option named `__proto__`.
 */
export async function argsOf(command: CommandDef): Promise<ArgsDef> {
  const args = await resolve<ArgsDef>(command.args ?? {});
  if (Object.hasOwn(args, droppedName)) {
    throw new TypeError(
      `An option cannot be named ${droppedName}, since the parser drops its value. Give it another name.`,
    );
  }
  return args;
}

/** Whether the command cannot run without the argument or option. */
export const isRequired = (arg: ArgDef) =>
  arg.type === 'positional' ? arg.required !== false && arg.default === undefined : arg.required;

/** Whether a command requires an argument or option: by its schema when it has one, else by its `args`. */
export function requiredOf(command: CommandDef): (key: string, arg: ArgDef) => boolean {
  const schema = inputOf(command);
  return schema ? (key) => requires(schema, key) : (_key, arg) => isRequired(arg) === true;
}

/** How the help writes an argument or option: an argument in capitals, an option with its flags and the value it takes. */
export function formOf(key: string, arg: ArgDef): string {
  const flags = written(key, arg);
  return arg.type === 'boolean' || arg.type === 'positional'
    ? flags
    : `${flags} <${arg.valueHint ?? key}>`;
}
