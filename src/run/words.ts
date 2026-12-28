/**
 * The check of the words that a command line gives a command, before the command runs: an option
 * with no value, a word that starts with `-` and is no option, and a word that no argument takes.
 */
import type { ArgDef, ArgsDef, CommandDef } from 'citty';
import { takesValue } from './arguments.ts';
import type { CommandWords } from './arguments.ts';
import { argsBeforeEnd, written } from '../commands/commands.ts';
import { UsageError } from '../errors/errors.ts';
import { listed } from '../input/input.ts';
import { isDashed, namesOf, optionNames } from './options.ts';

/** A word that a command line reads as options, not as a value: `-5` and `-` are values. */
const OPTION = /^-[a-zA-Z-]/;

/**
 * The key of the one of `options` that takes the word after `word` as its value, or none. In a group
 * of short options, such as `-jw`, the first that takes a value takes the letters after it.
 */
function takesNextWord(word: string, options: readonly [string, ArgDef][]): string | undefined {
  const long = /^--([^=]+)$/.exec(word)?.[1];
  if (long !== undefined) {
    return options.find(([key, arg]) => namesOf(key, arg).long.has(long))?.[0];
  }
  const letters = /^-(?!-)/.test(word) ? word.slice(1).split('') : [];
  const taking = letters.map(
    (letter) => options.find(([key, arg]) => namesOf(key, arg).short.has(letter))?.[0],
  );
  const first = taking.findIndex((key) => key !== undefined);
  return first === letters.length - 1 ? taking[first] : undefined;
}

/** The options of `args` that take a value, by their keys. */
const valueOptions = (args: ArgsDef): [string, ArgDef][] =>
  Object.entries(args).filter(([, arg]) => takesValue(arg));

/**
 * The first option with no value, as a usage error, or none. The parser gives such an option empty
 * text, or the option after it as its value.
 */
function noValue(rest: readonly string[], args: ArgsDef): UsageError | undefined {
  const options = valueOptions(args);
  const words = argsBeforeEnd(rest);
  for (const [at, word] of words.entries()) {
    const key = takesNextWord(word, options);
    const next = words[at + 1];
    if (key === undefined || (next !== undefined && !OPTION.test(next))) {
      continue;
    }
    const asValue = next === undefined ? '' : ` If ${next} is its value, write --${key}=${next}.`;
    return new UsageError(`--${key} needs a value.${asValue}`, [key]);
  }
  return undefined;
}

/** The words of `rest` before `--` that are no value of an option. */
function notValues(rest: readonly string[], args: ArgsDef): string[] {
  const options = valueOptions(args);
  const before = argsBeforeEnd(rest);
  return before.filter(
    (_, at) => at === 0 || takesNextWord(before[at - 1]!, options) === undefined,
  );
}

/**
 * The first word that starts with `-` and is no option and no value of one, such as `-5`, as a usage
 * error, or none. The parser drops such a word before `--`.
 */
function dashedWord({ name, rest }: CommandWords, args: ArgsDef): UsageError | undefined {
  const names = optionNames(args);
  const word = notValues(rest, args).find((each) => isDashed(each, names));
  return word === undefined
    ? undefined
    : new UsageError(
        `${name} has no option ${word}. To give ${word} as an argument, write it after --.`,
        [],
      );
}

/** The words of `rest` that are no option and no value of one, and each word after `--`. */
const plainWords = (rest: readonly string[], args: ArgsDef): string[] => [
  ...notValues(rest, args).filter((word) => word === '-' || !word.startsWith('-')),
  ...rest.slice(argsBeforeEnd(rest).length + 1),
];

/** The words that no argument of the command `name` takes, as one usage error, or none. */
function extraWords({ name, rest }: CommandWords, args: ArgsDef): UsageError | undefined {
  const positionals = Object.entries(args).filter(([, { type }]) => type === 'positional');
  const extra = plainWords(rest, args).slice(positionals.length);
  if (extra.length === 0) {
    return undefined;
  }
  const forms = positionals.map(([key, arg]) => written(key, arg));
  const takes = forms.length === 0 ? 'no argument' : `only ${listed(forms, 'conjunction')}`;
  return new UsageError(
    `${name} takes ${takes}, so it does not take ${listed(extra, 'conjunction')}. ` +
      `Leave out ${extra.length === 1 ? 'that word' : 'those words'}.`,
    positionals.map(([key]) => key),
  );
}

/**
 * What is wrong with the words that a command line gives `command`, whose arguments and options are
 * `args`, as a usage error, or none. The parser keeps each wrong word, and the command would run
 * without it. A command that takes more words than its arguments checks those itself. It does not
 * look for an option that the command does not take (see: unknownOption).
 */
export function wrongWords(
  words: CommandWords,
  args: ArgsDef,
  command: CommandDef,
): UsageError | undefined {
  const takesMore = 'takesMoreWords' in command && command.takesMoreWords === true;
  return (
    noValue(words.rest, args) ??
    dashedWord(words, args) ??
    (takesMore ? undefined : extraWords(words, args))
  );
}
