/**
 * The check of the arguments and options that a command line gives a command, before the command
 * runs: what it needs and does not get, and a value that an option cannot take.
 */
import { parseArgs } from 'citty';
import type { ArgsDef } from 'citty';
import type { z } from 'zod';
import { isRequired } from './command-args.ts';
import { written } from './commands.ts';
import { UsageError } from './errors.ts';
import { requires } from './input.ts';
import { nearest } from './nearest.ts';

/** The command that a command line names, and the words after its name. */
export interface CommandWords {
  /** Its whole command line, such as `scriv-tools format set`. */
  name: string;
  /** The words after its name. */
  rest: readonly string[];
}

/**
 * Every argument and option a command takes, as the parser reads them when it requires none and
 * checks no value.
 */
const unchecked = (args: ArgsDef): ArgsDef =>
  Object.fromEntries(
    Object.entries(args).map(([key, arg]) => [
      key,
      arg.type === 'enum'
        ? { ...arg, type: 'string', required: false }
        : { ...arg, required: false },
    ]),
  );

/** The value that the command line gives `key`: only an own key of `parsed`, never an inherited one. */
const givenValue = (parsed: Record<string, unknown>, key: string): unknown =>
  Object.hasOwn(parsed, key) ? parsed[key] : undefined;

/** Words as a list in a sentence, such as `a, b, or c`. */
const listed = new Intl.ListFormat('en', { type: 'disjunction' });

/**
 * What is wrong with the arguments and options that `rest` gives, as one usage error, or none. The
 * error names each one that the command needs and does not get. With none missing, it names the
 * first value that an option cannot take. The parser itself stops on the first of them, with an
 * error that does not say how to correct it.
 */
export function wrongArguments({ name, rest }: CommandWords, args: ArgsDef) {
  const parsed: Record<string, unknown> = parseArgs([...rest], unchecked(args));
  const missing = Object.entries(args)
    .filter(([key, arg]) => isRequired(arg) && givenValue(parsed, key) === undefined)
    .map(([key]) => key);
  if (missing.length > 0) {
    const forms = missing.map((key) => written(key, args[key]!)).join(', ');
    return new UsageError(`${name} needs ${forms}.`, missing);
  }
  for (const [key, arg] of Object.entries(args)) {
    const value = givenValue(parsed, key);
    if (arg.type !== 'enum' || typeof value !== 'string') {
      continue;
    }
    // An enum with no options takes any value, as the parser has it.
    const options = arg.options ?? [];
    if (options.length === 0 || options.includes(value)) {
      continue;
    }
    const near = nearest(value, options);
    const correct = near ? ` The nearest value is ${near}.` : '';
    return new UsageError(`--${key} takes ${listed.format(options)}, not ${value}.${correct}`, [
      key,
    ]);
  }
  return undefined;
}

/** Words as a list in a sentence that names all of them, such as `a, b, and c`. */
const listedAll = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * What a command with the schema of its input needs and its command line does not give, as the
 * check of the command says it, or nothing. It names only the values that the schema requires. It
 * checks no value: the command can read a value as another type before its check.
 */
export function missingInput({ name, rest }: CommandWords, args: ArgsDef, schema: z.ZodObject) {
  const parsed: Record<string, unknown> = parseArgs([...rest], unchecked(args));
  const missing = Object.keys(args).filter(
    (key) => requires(schema, key) && givenValue(parsed, key) === undefined,
  );
  if (missing.length === 0) {
    return undefined;
  }
  return `${name} needs ${listedAll.format(missing.map((key) => written(key, args[key]!)))}.`;
}
