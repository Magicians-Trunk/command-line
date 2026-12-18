/**
 * The schema of a command's whole input, by the keys of its `args`. For a command with one, the
 * schema alone decides what the command requires and which values it takes: the parser only reads
 * the command line, and the command checks its whole input once, with its answers in it.
 */
import type { ArgDef, ArgsDef, CommandDef } from 'citty';
import { z } from 'zod';
import { isRequired, written } from './commands.ts';
import type { Command } from './commands.ts';
import { UsageError } from './errors.ts';
import { nearest } from './nearest.ts';

/** A command with the schema of its whole input. */
export interface InputCommand<T extends ArgsDef = ArgsDef> extends Command<T> {
  input: z.ZodObject;
}

/** The schema of a command's whole input, or none. */
export const inputOf = (command: CommandDef): z.ZodObject | undefined =>
  'input' in command && command.input instanceof z.ZodObject ? command.input : undefined;

/** Whether `schema` requires the value of `key`: a value it leaves out fails the schema. */
export function requires(schema: z.ZodObject, key: string): boolean {
  const value = schema.shape[key];
  return value !== undefined && !value.safeParse(undefined).success;
}

/** Whether a command requires an argument or option: by its schema when it has one, else by its `args`. */
export function requiredOf(command: CommandDef): (key: string, arg: ArgDef) => boolean {
  const schema = inputOf(command);
  return schema ? (key) => requires(schema, key) : (_key, arg) => isRequired(arg) === true;
}

/**
 * Words as a list in a sentence, as an error names the arguments and options that it is about.
 *
 * @param words - The words, in their order.
 * @param type - `conjunction` joins the last word with "and", and `disjunction` with "or".
 * @returns The list, such as `a, b, and c` or `a, b, or c`.
 *
 * @example
 * ```ts
 * listed(['--to', '--new'], 'disjunction'); // '--to or --new'
 * ```
 */
export const listed = (words: readonly string[], type: 'conjunction' | 'disjunction'): string =>
  new Intl.ListFormat('en', { type }).format(words);

/**
 * How an error names a value: its option, a part of the value in its option, or the whole input. Each
 * key of the schema is a key of `args`.
 */
function valueName(args: ArgsDef, path: readonly PropertyKey[]): string {
  const [key, ...inside] = path.map(String);
  if (key === undefined) {
    return 'the input';
  }
  const form = written(key, args[key]!);
  return inside.length > 0 ? `${inside.join('.')} in ${form}` : form;
}

/** The value at `path` in `input`. */
const valueAt = (input: unknown, path: readonly PropertyKey[]): unknown =>
  path.reduce<unknown>((value, key) => Reflect.get(Object(value), key), input);

/** A type, with its article: `a number`, `an object`. */
const aType = (type: string) => `${/^[aeiou]/.test(type) ? 'an' : 'a'} ${type}`;

/**
 * A value as an error writes it: text as it is, as the command line gives it, and the rest as JSON,
 * empty text too.
 */
const shown = (value: unknown) =>
  typeof value === 'string' && value !== '' ? value : JSON.stringify(value);

/** What is wrong with one value, in a sentence. */
function wrongValue(args: ArgsDef, input: unknown, issue: z.core.$ZodIssue): string {
  const name = valueName(args, issue.path);
  const given = shown(valueAt(input, issue.path));
  if (issue.code === 'invalid_value') {
    const values = issue.values.map(shown);
    const near = nearest(given, values);
    const correct = near ? ` The nearest value is ${near}.` : '';
    return `${name} takes ${listed(values, 'disjunction')}, not ${given}.${correct}`;
  }
  if (issue.code === 'invalid_type') {
    return `${name} takes ${aType(issue.expected)}, not ${given}.`;
  }
  return `${name} is wrong: ${issue.message}.`;
}

/** Whether the input leaves out the value of `issue`, at any depth. An issue of the whole input never does. */
const absentFrom = (input: Record<string, unknown>, issue: z.core.$ZodIssue) =>
  issue.path.length > 0 && valueAt(input, issue.path) === undefined;

/**
 * Checks the whole input of the command `name` against its schema, once, and gives back the input as
 * the schema parses it. A value that the schema requires and the input leaves out, at any depth, and
 * a value that the schema refuses, are a usage error, which names each one by its whole path.
 */
export function checkInput<S extends z.ZodObject>(
  name: string,
  schema: S,
  input: Record<string, unknown>,
  args: ArgsDef,
): z.infer<S> {
  const checked = schema.safeParse(input);
  if (checked.success) {
    return checked.data;
  }
  const { issues } = checked.error;
  const missing = issues.filter((issue) => absentFrom(input, issue));
  const wrong = issues.filter((issue) => !absentFrom(input, issue));
  const sentences = [
    ...(missing.length > 0
      ? [
          `${name} needs ${listed(
            missing.map(({ path }) => valueName(args, path)),
            'conjunction',
          )}.`,
        ]
      : []),
    ...wrong.map((issue) => wrongValue(args, input, issue)),
  ];
  const about = [...new Set(issues.map(({ path }) => String(path[0])))];
  throw new UsageError(sentences.join(' '), about);
}
