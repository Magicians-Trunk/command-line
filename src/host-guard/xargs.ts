import { nameOf } from './name-of.ts';
import { powershellNames } from './powershell-script.ts';
import { manyScripts, unixShells } from './unix-shell.ts';
import { windowsShell } from './windows-shell.ts';

/** The options that name the word that stdin replaces, with that word when they hold it. */
const namesWord = /^-[0oprtx]*[IJ](.*)$/s;
/** The options that replace the word they hold, or `{}`. */
const replacesBraces = /^(?:-i|--replace(?:=|$))(.*)$/s;

/** The option of macOS that puts many words in place of one. */
const putsManyWords = /^-[0oprtx]*J/;

/** The word that the option at `place` lets stdin replace, if it is such an option. */
function replacedWord(option: string, place: number, options: string[]): string[] {
  const named = namesWord.exec(option)?.[1];
  if (named !== undefined) {
    return [named || options[place + 1]!];
  }
  const braces = replacesBraces.exec(option)?.[1];
  return braces === undefined ? [] : [braces || '{}'];
}

/** Whether words after the script of the shell `name` can hold more script. */
const readsMoreScript = (name: string) =>
  manyScripts.has(name) || powershellNames.has(name) || name === windowsShell;

/**
 * Whether stdin gives `xargs` a command or a script. `behind` has the words after the `options` of
 * `xargs`, and `run` the words of the command that they run through other wrappers.
 */
export function runsStdin(options: string[], behind: string[], run: string[]): boolean {
  const [command] = run;
  if (command === undefined) {
    // With no words behind it, `xargs` prints. Behind it, a wrapper takes its command from stdin.
    return behind.length > 0;
  }
  const replaced = options.flatMap(replacedWord);
  const name = nameOf(command);
  if (readsMoreScript(name) || (replaced.length > 0 && unixShells.has(name))) {
    return true;
  }
  // Many words in place of one before the command can hold the command too.
  const before = options.some((option) => putsManyWords.test(option))
    ? behind.slice(0, behind.length - run.length)
    : [];
  return [...before, command].some((word) => replaced.some((each) => word.includes(each)));
}
