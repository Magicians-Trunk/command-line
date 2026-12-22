import type { ArgDef, ArgsDef } from 'citty';
import { argsBeforeEnd } from '../commands/commands.ts';
import { UsageError } from '../errors/errors.ts';
import { nearestSentence } from '../nearest/nearest.ts';

/** The names of options, as a command line writes them: after `--`, or one letter after `-`. */
interface OptionNames {
  long: Set<string>;
  short: Set<string>;
}

/** Every name the command line takes for the option `key`: its key, kebab and camel case, and aliases. */
export function namesOf(key: string, arg: ArgDef): OptionNames {
  const camel = key.replaceAll(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
  const kebab = key.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
  const names = [...new Set([key, camel, kebab])];
  const aliases = [('alias' in arg ? arg.alias : undefined) ?? []].flat();
  return {
    long: new Set([
      ...names,
      ...(arg.type === 'boolean' ? names.map((each) => `no-${each}`) : []),
      ...aliases.filter((alias) => alias.length > 1),
    ]),
    short: new Set(aliases.filter((alias) => alias.length === 1)),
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
  };
}

/**
 * The word of `arg` that names an option the command does not take, as written, or none. For a
 * long option, that is the word before any `=`. For short options, it is the whole word, since a
 * value that starts with `-`, such as `-zebra`, reads as short options too.
 */
function notTaken(arg: string, { long, short }: OptionNames) {
  const given = /^--([^=]+)/.exec(arg)?.[1];
  if (given !== undefined) {
    return long.has(given) ? undefined : `--${given}`;
  }
  const letters = /^-([a-zA-Z]+)/.exec(arg)?.[1] ?? '';
  // A short option is one ASCII letter.
  return letters.split('').every((each) => short.has(each)) ? undefined : arg;
}

/** A word that a person writes as the name of an option: `--` and a name, or `-` and one letter. */
const PLAIN_OPTION = /^(?:--[a-zA-Z][a-zA-Z0-9-]*|-[a-zA-Z])$/;

/**
 * What to say when `command` has no option `word`: the nearest of its `options`, when one is near.
 * With none near, for a word that is not the plain name of an option, such as `-zebra` or `--5`, it
 * says how to give it as a value.
 */
function noOption(command: string, word: string, options: readonly string[]): string {
  const near = nearestSentence('option', word, options);
  const told = `${command} has no option ${word}.${near}`;
  if (near !== '' || PLAIN_OPTION.test(word)) {
    return told;
  }
  return `${told} If ${word} is the value of an option, write it after an equals sign, such as --option=${word}.`;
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
  const names = { long: new Set(options), short: new Set(['h']) };
  const unknown = argsBeforeEnd(rawArgs)
    .map((arg) => notTaken(arg, names))
    .find((each) => each !== undefined);
  if (unknown === undefined) {
    return undefined;
  }
  return noOption(
    command,
    unknown,
    options.map((each) => `--${each}`),
  );
}

/**
 * The first option on a command line that the command does not take, as a usage error with the
 * nearest option it does take. Without this, the parser keeps the option and the command ignores
 * it. Then a mistyped option changes nothing, and the command still succeeds.
 */
export function unknownOption(command: string, rawArgs: readonly string[], args: ArgsDef) {
  const names = optionNames(args);
  for (const arg of argsBeforeEnd(rawArgs)) {
    const unknown = notTaken(arg, names);
    if (unknown === undefined) {
      continue;
    }
    const options = Object.entries(args)
      .filter(([, def]) => def.type !== 'positional')
      .map(([key]) => `--${key}`);
    return new UsageError(noOption(command, unknown, options), []);
  }
  return undefined;
}
