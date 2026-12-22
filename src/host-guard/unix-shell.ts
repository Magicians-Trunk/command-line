import { plainCommands, unquoted } from './plain-script.ts';
import type { PlainGrammar } from './plain-script.ts';

/** The names that start a Unix shell. */
export const unixShells = new Set([
  'sh',
  'ash',
  'dash',
  'bash',
  'rbash',
  'zsh',
  'ksh',
  'mksh',
  'csh',
  'tcsh',
  'fish',
]);

/** A script of plain words: nothing in it expands, redirects, escapes or comments. */
export const unixGrammar: PlainGrammar = {
  word: /(?:[A-Za-z0-9_@%+=:,./~-]|'[^'\\]*'|"[^"$`\\!]*")+/y,
  blanks: /[ \t]+/y,
  separators: /[;&|\n]+/y,
};

/**
 * The words of a shell that run a command out of the words after them, or that give a command a new
 * name, so the command can't be read from its own first word.
 */
export const shellWords = new Set([
  '-',
  '.',
  'source',
  'eval',
  'emulate',
  'hash',
  'compgen',
  'mapfile',
  'readarray',
  'hup',
  'builtin',
  'trap',
  'alias',
  'function',
  'if',
  'then',
  'elif',
  'else',
  'while',
  'until',
  'for',
  'foreach',
  'select',
  'case',
  'do',
  'repeat',
  'coproc',
  'begin',
  'and',
  'or',
  'not',
  'noglob',
  'nocorrect',
]);

/** An assignment before a command, such as `HOME=/tmp`. */
const assignment = /^\w+\+?=/;

/** A long option before the script that leaves it as it is, or a dash that ends the options. */
const plainLongOption = /^(?:-|--(?:login|noprofile|norc|posix)?)$/;

/**
 * Letters before the script that leave it as it is, such as `-lc`. An `s` takes the script from stdin.
 * In some shells, a capital letter takes the next word.
 */
const smallLetters = /^[-+][a-rt-z]+$/;
const anyLetters = /^[-+][a-rt-zA-Z]+$/;

/** The shells where `-O` takes the name of a setting from the next word. */
const bashes = new Set(['bash', 'rbash']);
/** The shells whose options after the script can give one more script. */
export const manyScripts = new Set(['fish', 'csh', 'tcsh']);

/**
 * How many words the option `word` of `shell` takes, with its own. An `o` at its end takes the name of
 * a setting from the next word. There are none for a word that the guard can't read, such as `-obeep`.
 */
function optionWords(shell: string, word: string): number | undefined {
  if (plainLongOption.test(word)) {
    return 1;
  }
  const isBash = bashes.has(shell);
  if (!(isBash || shell === 'zsh' ? anyLetters : smallLetters).test(word)) {
    return undefined;
  }
  const setting = word.search(isBash ? /[oO]/ : /o/);
  if (setting === -1) {
    return 1;
  }
  return setting === word.length - 1 ? 2 : undefined;
}

/** The words of a command past the assignments before it, such as `HOME=/tmp`. */
function pastAssignments(words: string[]): string[] {
  const command = words.findIndex((word) => !assignment.test(word));
  return command === -1 ? [] : words.slice(command);
}

/** A word that zsh takes as the path of the command after the equals sign, such as `=sudo`. */
const zshPath = /^=[^=]/;

/** The script that `args` give a shell after `-c`, if they hold one that the guard can find. */
function scriptOf(shell: string, args: string[]): string | undefined {
  let at = 0;
  let command = false;
  for (let word = args[at]; word !== undefined && /^[-+]/.test(word); word = args[at]) {
    const taken = optionWords(shell, word);
    if (taken === undefined) {
      return undefined;
    }
    command ||= /^-[^-]*c/.test(word);
    at += taken;
  }
  // fish takes `-c` with the script in the same word.
  const readable = shell !== 'fish' || args[0] === '-c';
  const more = manyScripts.has(shell) && args.slice(at + 1).some((arg) => arg.startsWith('-'));
  return command && readable && !more ? args[at] : undefined;
}

/**
 * The words of each command that the Unix shell `shell` runs with `args`. There are none when the
 * script comes from a file or from stdin, or when it is more than a plain list of commands.
 */
export function unixCommands(shell: string, args: string[]): string[][] | undefined {
  if (args[0] === '--version' || args[0] === '--help') {
    return [];
  }
  const script = scriptOf(shell, args);
  const read = script === undefined ? undefined : plainCommands(script, unixGrammar);
  const commands = read?.map((words) => words.map(unquoted));
  return commands?.flat().some((word) => zshPath.test(word))
    ? undefined
    : commands?.map(pastAssignments).filter((words) => words.length > 0);
}
