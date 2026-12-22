import { nameOf } from './name-of.ts';
import { plainCommands, unquoted } from './plain-script.ts';
import { unixGrammar } from './unix-shell.ts';
import { runsStdin } from './xargs.ts';

/** The options of a wrapper, as macOS and GNU document them, and what it takes before its command. */
interface Wrapper {
  /** The letters of the options with no value, such as `i` for `env -i`. */
  flags?: string;
  /** The letters of the options with a value, such as `n` for `nice -n 10`. */
  values?: string;
  /** The letters of the options that only print, such as `v` for `command -v`. */
  prints?: string;
  /** The names of the long options with no value of their own, or with one only after `=`. */
  longFlags?: string[];
  /** The names of the long options with a value. */
  longValues?: string[];
  /** Options that are no letters and no long names, such as `-arm64`. */
  others?: RegExp;
  /** An option of that kind that takes the next word, such as `-arch arm64`. */
  otherValue?: string;
  /** Whether the wrapper gives its command more words from stdin, as `xargs` does. */
  readsStdin?: boolean;
  /** The option whose value holds more words of the wrapper's own command line, such as `env -S`. */
  splits?: RegExp;
  /** Whether assignments, such as `HOME=/tmp`, go before the command. */
  assignments?: boolean;
  /** How many words go before the command, such as the duration of `timeout`. */
  operands?: number;
}

/** The commands that run the command in their arguments, such as `env security`. */
const wrappers = new Map<string, Wrapper>([
  [
    'env',
    {
      flags: 'i0v',
      values: 'uCPa',
      longFlags: [
        'ignore-environment',
        'null',
        'debug',
        'block-signal',
        'default-signal',
        'ignore-signal',
        'list-signal-handling',
      ],
      longValues: ['unset', 'chdir', 'argv0'],
      others: /^-$/,
      splits: /^(?:-[i0v]*S|--split-string(?:=|$))(.*)$/s,
      assignments: true,
    },
  ],
  ['nohup', {}],
  ['nice', { values: 'n', longValues: ['adjustment'], others: /^(?:-[-+]?|\+)\d+$/ }],
  [
    'time',
    {
      flags: 'alhpvq',
      values: 'of',
      prints: 'V',
      longFlags: ['append', 'portability', 'quiet', 'verbose'],
      longValues: ['output', 'format'],
    },
  ],
  [
    'timeout',
    {
      flags: 'fpv',
      values: 'ks',
      longFlags: ['foreground', 'preserve-status', 'verbose'],
      longValues: ['kill-after', 'signal'],
      operands: 1,
    },
  ],
  ['setsid', { flags: 'cfw', prints: 'hV', longFlags: ['ctty', 'fork', 'wait'] }],
  ['caffeinate', { flags: 'dimsu', values: 'tw' }],
  [
    'arch',
    {
      flags: 'c',
      values: 'de',
      prints: 'h',
      others: /^-(?:32|64|i386|x86_64h?|arm64e?)$/,
      otherValue: '-arch',
    },
  ],
  [
    'xargs',
    {
      flags: '0oprtx',
      values: 'EIJLnPRSsad',
      longFlags: [
        'null',
        'open-tty',
        'interactive',
        'no-run-if-empty',
        'verbose',
        'exit',
        'show-limits',
        'replace',
        'eof',
        'max-lines',
        'process-slot-var',
      ],
      longValues: ['arg-file', 'delimiter', 'max-args', 'max-procs', 'max-chars'],
      others: /^-[eil]/,
      readsStdin: true,
    },
  ],
  ['stdbuf', { values: 'ioe', longValues: ['input', 'output', 'error'] }],
  ['command', { flags: 'p', prints: 'vV' }],
  ['exec', { flags: 'cl', values: 'a' }],
]);

/** What an option does to the words after it, or `unknown` for one that the wrapper does not document. */
type Option = 'flag' | 'takes the next word' | 'prints' | 'unknown';

/** Reads a long option, such as `--signal=TERM`. */
function longOption({ longFlags, longValues }: Wrapper, option: string): Option {
  const [name = '', value] = option.slice('--'.length).split('=', 2);
  if (name === 'help' || name === 'version') {
    return 'prints';
  }
  if (longValues?.includes(name)) {
    return value === undefined ? 'takes the next word' : 'flag';
  }
  return longFlags?.includes(name) ? 'flag' : 'unknown';
}

/** Reads the options of one word, such as `-n`, `-n10` or `-iu`. */
function optionOf(wrapper: Wrapper, word: string): Option {
  if (wrapper.others?.test(word)) {
    return 'flag';
  }
  if (word === wrapper.otherValue) {
    return 'takes the next word';
  }
  if (word.startsWith('--')) {
    return longOption(wrapper, word);
  }
  const letters = Array.from(word.slice(1));
  const at = letters.findIndex((letter) => !wrapper.flags?.includes(letter));
  const letter = letters[at];
  if (letter === undefined) {
    return letters.length > 0 ? 'flag' : 'unknown';
  }
  if (wrapper.prints?.includes(letter)) {
    return 'prints';
  }
  if (!wrapper.values?.includes(letter)) {
    return 'unknown';
  }
  return at === letters.length - 1 ? 'takes the next word' : 'flag';
}

/**
 * The words after an option that splits its value into words, with those words before them. `value`
 * is the part of the value in the option's own word, and `after` the words after it. There are none
 * when the value is more than plain words.
 */
function withSplit(value: string, after: string[]): string[] | undefined {
  const [text = '', ...rest] = value === '' ? after : [value, ...after];
  const commands = plainCommands(text, unixGrammar);
  return commands && commands.length <= 1 ? [...commands.flat().map(unquoted), ...rest] : undefined;
}

/** The words from the command on, past the assignments and the operands before it. */
function fromCommand({ assignments, operands = 0 }: Wrapper, words: string[]): string[] {
  const command = assignments ? words.findIndex((word) => !word.includes('=')) : operands;
  return command === -1 ? [] : words.slice(command);
}

/**
 * The words of the command that `wrapper` runs with `args`, past the wrapper's own options.
 * They are empty when no command is there, and `prints` stands for a wrapper that runs none, such as
 * `command -v`. There are none for an option that the wrapper does not document, since the next word
 * can be its value or the command.
 */
function commandBehind(wrapper: Wrapper, args: string[]): string[] | 'prints' | undefined {
  let rest = args;
  for (
    let word = rest[0];
    word !== undefined && (word.startsWith('-') || wrapper.others?.test(word));
    word = rest[0]
  ) {
    const after = rest.slice(1);
    if (word === '--') {
      return fromCommand(wrapper, after);
    }
    const value = wrapper.splits?.exec(word)?.[1];
    if (value !== undefined) {
      const split = withSplit(value, after);
      return split && commandBehind(wrapper, split);
    }
    const option = optionOf(wrapper, word);
    if (option === 'unknown') {
      return undefined;
    }
    if (option === 'prints') {
      return 'prints';
    }
    rest = option === 'flag' ? after : after.slice(1);
  }
  return fromCommand(wrapper, rest);
}

/** The wrapper `name`, if it is one. Homebrew puts a `g` before the name of a GNU command. */
const wrapperOf = (name: string) =>
  wrappers.get(name) ?? (name.startsWith('g') ? wrappers.get(name.slice(1)) : undefined);

/**
 * The words of the command that `words` runs, through each wrapper: `security list` for
 * `env nice security list`. A wrapper that only prints is the command itself. The words are empty
 * when no command is there. There are none when the options of a wrapper can't be read, or when stdin
 * gives the command or its script.
 */
export function unwrapped(words: string[]): string[] | undefined {
  const [command, ...args] = words;
  const wrapper = command === undefined ? undefined : wrapperOf(nameOf(command));
  const behind = wrapper && commandBehind(wrapper, args);
  if (wrapper === undefined || behind === 'prints') {
    return words;
  }
  const run = behind && unwrapped(behind);
  if (!behind || !run || !wrapper.readsStdin) {
    return run;
  }
  const options = args.slice(0, args.length - behind.length);
  return runsStdin(options, behind, run) ? undefined : run;
}
