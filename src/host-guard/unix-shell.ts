import { plainCommands } from './plain-script.ts';
import type { PlainGrammar } from './plain-script.ts';

/** The names that start a Unix shell. */
export const unixShells = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'csh', 'tcsh', 'fish']);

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
  '.',
  'source',
  'eval',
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

/**
 * The options before the script that leave it as it is, such as `-lc`, `--login` or `--`. An `s`
 * takes the script from stdin.
 */
const plainOption = /^(?:[-+][a-rt-zA-Z]*|--(?:login|noprofile|norc|posix)?)$/;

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
  for (let arg = args[at]; arg !== undefined && plainOption.test(arg); arg = args[at]) {
    const letters = arg.startsWith('--') ? '' : arg;
    command ||= letters.startsWith('-') && letters.includes('c');
    // Each `o` and `O` takes the name of a setting from the next word.
    at += 1 + letters.replace(/[^oO]/g, '').length;
  }
  // fish takes `-c` with the script in the same word, and runs more scripts from other options.
  const readable = shell !== 'fish' || args[0] === '-c';
  const more = args.slice(at + 1).some((arg) => arg.startsWith('-'));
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
  const commands = script === undefined ? undefined : plainCommands(script, unixGrammar);
  return commands?.flat().some((word) => zshPath.test(word))
    ? undefined
    : commands?.map(pastAssignments).filter((words) => words.length > 0);
}
