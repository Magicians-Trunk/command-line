/**
 * The check of the arguments and options that a command line gives a command, before the command
 * runs: what it needs and does not get, and a value that an option cannot take.
 */
import { parseArgs } from 'citty';
import type { ArgDef, ArgsDef, StringArgDef } from 'citty';
import type { z } from 'zod';
import { isRequired } from '../commands/command-args.ts';
import { written } from '../commands/commands.ts';
import { UsageError } from '../errors/errors.ts';
import { listed, requires } from '../input/input.ts';
import { nearestSentence, ownValue } from '../nearest/nearest.ts';

/** The command that a command line names, and the words after its name. */
export interface CommandWords {
  /** Its whole command line, such as `scriv-tools format set`. */
  name: string;
  /** The words after its name. */
  rest: readonly string[];
}

/** Whether an option takes a value. One with no `type` does. */
export const takesValue = ({ type }: ArgDef): boolean =>
  type !== 'boolean' && type !== 'positional';

/** `arg` as an option that takes text, with its default as text. */
function asText({ default: preset, ...arg }: ArgDef): StringArgDef {
  return { ...arg, type: 'string', ...(preset !== undefined && { default: String(preset) }) };
}

/** Every argument and option a command takes, where an option with no `type` is a text option. */
export const typed = (args: ArgsDef): ArgsDef =>
  Object.fromEntries(
    Object.entries(args).map(([key, arg]) => [key, arg.type === undefined ? asText(arg) : arg]),
  );

/**
 * Every argument and option a command takes, as the parser reads them when it requires none and
 * checks no value.
 */
export const unchecked = (args: ArgsDef): ArgsDef =>
  Object.fromEntries(
    Object.entries(typed(args)).map(([key, arg]) => [
      key,
      arg.type === 'enum'
        ? { ...arg, type: 'string', required: false }
        : { ...arg, required: false },
    ]),
  );

/**
 * What is wrong with the arguments and options that `rest` gives, as one usage error, or none. The
 * error names each one that the command needs and does not get. With none missing, it names the
 * first value that an option cannot take. The parser itself stops on the first of them, with an
 * error that does not say how to correct it.
 */
export function wrongArguments({ name, rest }: CommandWords, args: ArgsDef) {
  const parsed: Record<string, unknown> = parseArgs([...rest], unchecked(args));
  const missing = Object.entries(args)
    .filter(([key, arg]) => isRequired(arg) && ownValue(parsed, key) === undefined)
    .map(([key]) => key);
  if (missing.length > 0) {
    const forms = missing.map((key) => written(key, args[key]!)).join(', ');
    return new UsageError(`${name} needs ${forms}.`, missing);
  }
  for (const [key, arg] of Object.entries(args)) {
    const value = ownValue(parsed, key);
    if (arg.type !== 'enum' || typeof value !== 'string') {
      continue;
    }
    // An enum with no options takes any value, as the parser has it.
    const options = arg.options ?? [];
    if (options.length === 0 || options.includes(value)) {
      continue;
    }
    const correct = nearestSentence('value', value, options);
    return new UsageError(
      `--${key} takes ${listed(options, 'disjunction')}, not ${value}.${correct}`,
      [key],
    );
  }
  return undefined;
}

/**
 * What a command with the schema of its input needs and its command line does not give, as the
 * check of the command says it, or nothing. It names only the values that the schema requires. It
 * checks no value: the command can read a value as another type before its check.
 */
export function missingInput({ name, rest }: CommandWords, args: ArgsDef, schema: z.ZodObject) {
  const parsed: Record<string, unknown> = parseArgs([...rest], unchecked(args));
  const missing = Object.keys(args).filter(
    (key) => requires(schema, key) && ownValue(parsed, key) === undefined,
  );
  if (missing.length === 0) {
    return undefined;
  }
  const forms = missing.map((key) => written(key, args[key]!));
  return `${name} needs ${listed(forms, 'conjunction')}.`;
}
