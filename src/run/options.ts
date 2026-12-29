import type { ArgDef, ArgsDef } from 'citty';
import { takesValue } from './arguments.ts';
import { argsBeforeEnd } from '../commands/commands.ts';
import { UsageError } from '../errors/errors.ts';
import { nearestSentence, ownValue } from '../nearest/nearest.ts';

/** The names of options, as a command line writes them: after `--`, or one letter after `-`. */
interface OptionNames {
  long: Set<string>;
  short: Set<string>;
  /** Each of `short` that takes a value. */
  taking: Set<string>;
}

/** Every name the command line takes for the option `key`: its key, kebab and camel case, and aliases. */
export function namesOf(key: string, arg: ArgDef): OptionNames {
  const camel = key.replaceAll(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
  const kebab = key.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  const names = [...new Set([key, camel, kebab])];
  const aliases = [('alias' in arg ? arg.alias : undefined) ?? []].flat();
  const short = new Set(aliases.filter((alias) => alias.length === 1));
  return {
    long: new Set([
      ...names,
      ...(arg.type === 'boolean' ? names.map((each) => `no-${each}`) : []),
      ...aliases.filter((alias) => alias.length > 1),
    ]),
    short,
    taking: takesValue(arg) ? short : new Set(),
  };
}

/** Every name the command line takes for an option of `args`, and for the help. */
export function optionNames(args: ArgsDef): OptionNames {
  const options = Object.entries(args)
    .filter(([, arg]) => arg.type !== 'positional')
    .map(([key, arg]) => namesOf(key, arg));
  return {
    long: new Set(['help', ...options.flatMap(({ long }) => [...long])]),
    short: new Set(['h', ...options.flatMap(({ short }) => [...short])]),
    taking: new Set(options.flatMap(({ taking }) => [...taking])),
  };
}

/**
 * The names of the short options that `arg` groups, such as `j` and `w` in `-jw5`, and the text after
 * them. A name is an ASCII letter, or another character that is an alias.
 */
function shortGroup(arg: string, { short }: OptionNames): { names: string[]; after: string } {
  const all = /^-(?!-)/.test(arg) ? arg.slice(1).split('') : [];
  const end = all.findIndex((each) => !/[a-zA-Z]/.test(each) && !short.has(each));
  const names = end === -1 ? all : all.slice(0, end);
  return { names, after: arg.slice(1 + names.length) };
}

/**
 * The word of `arg` that names an option the command does not take, as written, or none. For a
 * long option, that is the word before any `=`. For short options, it is the whole word, since a
 * value that starts with `-`, such as `-zebra`, reads as short options too.
 */
function notTaken(arg: string, names: OptionNames): string | undefined {
  if (arg.startsWith('--=')) {
    return arg;
  }
  const given = /^--([^=]+)/.exec(arg)?.[1];
  if (given !== undefined) {
    return names.long.has(given) ? undefined : `--${given}`;
  }
  return shortGroup(arg, names).names.every((each) => names.short.has(each)) ? undefined : arg;
}

/**
 * What to say when `arg` gives a value to an option that takes none, or nothing: a `--no-` form, or a
 * group of short options where none takes a value. The parser drops such a value.
 */
function valueNotTaken(arg: string, names: OptionNames): string | undefined {
  const [, negated, given] = /^(--no-[^=]*)(=.*)$/s.exec(arg) ?? [];
  if (negated !== undefined) {
    return `${negated} takes no value. Leave out ${given}.`;
  }
  const { names: letters, after } = shortGroup(arg, names);
  if (letters.length === 0 || after === '' || letters.some((each) => names.taking.has(each))) {
    return undefined;
  }
  return `-${letters.at(-1)} takes no value. Leave out ${after}.`;
}

/** A word that a person writes as the name of an option: `--` and a name, or `-` and one letter. */
const PLAIN_OPTION = /^(?:--[a-zA-Z][a-zA-Z0-9-]*|-[a-zA-Z])$/;

/**
 * What to say when `command` has no option `word`: the nearest of its `options`, when one is near.
 * With none near, for a word that is not the plain name of an option, such as `-zebra` or `--5`, it
 * says how to give it as a value. When `instead` has a sentence for the option, it gives that one.
 */
function noOption(
  command: string,
  word: string,
  options: readonly string[],
  instead: Readonly<Record<string, string>>,
): string {
  const use = ownValue(instead, `${command} ${word}`);
  if (use !== undefined) {
    return `${command} has no option ${word}. ${use}`;
  }
  const near = nearestSentence('option', word, options);
  const told = `${command} has no option ${word}.${near}`;
  if (near !== '' || PLAIN_OPTION.test(word)) {
    return told;
  }
  return `${told} If ${word} is the value of an option, write it after an equals sign, such as --option=${word}.`;
}

/**
 * What to say of the first wrong option in `rawArgs`, the words that a command line gives `command`,
 * or nothing. It is an option that is not in `names`, with what `instead` says to use or the nearest
 * of `options`, or an option with a value that it does not take.
 */
function wrongOption(
  command: string,
  rawArgs: readonly string[],
  names: OptionNames,
  options: readonly string[],
  instead: Readonly<Record<string, string>> = {},
): string | undefined {
  for (const arg of argsBeforeEnd(rawArgs)) {
    const unknown = notTaken(arg, names);
    const wrong =
      unknown === undefined
        ? valueNotTaken(arg, names)
        : noOption(command, unknown, options, instead);
    if (wrong !== undefined) {
      return wrong;
    }
  }
  return undefined;
}

/**
 * What to say when `command`, the tool or a command group, does not have an option in `rawArgs`, the
 * words before a command's name. It names the first option that is not in `options`, and the nearest
 * that is. None when `options` has each one.
 */
export function unknownGroupOption(
  command: string,
  rawArgs: readonly string[],
  options: readonly string[],
): string | undefined {
  const names = { long: new Set(options), short: new Set(['h']), taking: new Set<string>() };
  const forms = options.map((each) => `--${each}`);
  const wrong = wrongOption(command, rawArgs, names, forms);
  if (wrong !== undefined) {
    return wrong;
  }
  const dashed = argsBeforeEnd(rawArgs).find((word) => isDashed(word, names));
  return dashed === undefined ? undefined : `${command} has no option ${dashed}.`;
}

/** Whether `word` starts with `-` and names no option, such as `-5`. The parser drops such a word. */
export const isDashed = (word: string, names: OptionNames): boolean =>
  /^-[^-]/.test(word) && shortGroup(word, names).names.length === 0;

/**
 * The first wrong option on a command line, as a usage error: one that the command does not take,
 * with what `instead` says to use or the nearest option it does take, or one with a value that it
 * does not take. Without this, the parser keeps the option and the command ignores it. Then a
 * mistyped option changes nothing, and the command still succeeds.
 */
export function unknownOption(
  command: string,
  rawArgs: readonly string[],
  args: ArgsDef,
  instead: Readonly<Record<string, string>> = {},
) {
  const options = Object.entries(args)
    .filter(([, def]) => def.type !== 'positional')
    .map(([key]) => `--${key}`);
  const wrong = wrongOption(command, rawArgs, optionNames(args), options, instead);
  return wrong === undefined ? undefined : new UsageError(wrong, []);
}
