/** The arguments and options of a command, as the help and the checks of a command line read them. */
import type { ArgDef, ArgsDef, CommandDef } from 'citty';
import { resolve, written } from './commands.ts';
import { inputOf, requires } from './input.ts';

/** The arguments and options that a command takes: none when it defines none. */
export const argsOf = async (command: CommandDef): Promise<ArgsDef> =>
  resolve<ArgsDef>(command.args ?? {});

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
