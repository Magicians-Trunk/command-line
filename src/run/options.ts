import type { ArgsDef } from 'citty';
import { argsBeforeEnd } from '../commands/commands.ts';
import { UsageError } from '../errors/errors.ts';
import { nearest } from '../nearest/nearest.ts';

/** Every name the command line takes for an option: its key, kebab and camel case, and aliases. */
export function optionNames(args: ArgsDef): { long: Set<string>; short: Set<string> } {
  const long = new Set(['help']);
  const short = new Set(['h']);
  for (const [key, arg] of Object.entries(args)) {
    if (arg.type === 'positional') {
      continue;
    }
    const camel = key.replaceAll(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    const kebab = key.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
    for (const each of new Set([key, camel, kebab])) {
      long.add(each);
      if (arg.type === 'boolean') {
        long.add(`no-${each}`);
      }
    }
    for (const alias of [('alias' in arg ? arg.alias : undefined) ?? []].flat()) {
      (alias.length === 1 ? short : long).add(alias);
    }
  }
  return { long, short };
}

/**
 * The word of `arg` that names an option the command does not take, as written, or none. For a
 * long option, that is the word before any `=`. For short options, it is the whole word, since a
 * value that starts with `-`, such as `-zebra`, reads as short options too.
 */
function notTaken(arg: string, { long, short }: ReturnType<typeof optionNames>) {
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
 * What to say when `command` has no option `word`, and no option is near it. For a word that is
 * not the plain name of an option, such as `-zebra` or `--5`, it says how to give it as a value.
 */
function noOptionNear(command: string, word: string): string {
  const told = `${command} has no option ${word}.`;
  if (PLAIN_OPTION.test(word)) {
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
  const near = nearest(
    unknown,
    options.map((each) => `--${each}`),
  );
  return near
    ? `${command} has no option ${unknown}. The nearest option is ${near}.`
    : noOptionNear(command, unknown);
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
    const near = nearest(unknown, options);
    return new UsageError(
      near
        ? `${command} has no option ${unknown}. The nearest option is ${near}.`
        : noOptionNear(command, unknown),
      [],
    );
  }
  return undefined;
}
