import { readAt } from './read-at.ts';

/** How the text of a shell splits into commands, each as a pattern that matches in one place. */
export interface PlainGrammar {
  /** One word, with its quoted parts. */
  word: RegExp;
  /** The blanks between two words. */
  blanks: RegExp;
  /** What goes between two commands. */
  separators: RegExp;
}

/** The quotes around each part of a word. */
const quotes = /'([^']*)'|"([^"]*)"/g;

/** `word` without its quotes. */
export const unquoted = (word: string) => word.replace(quotes, '$1$2');

/**
 * The words of each command in `script`, with their quotes. There are none when the script holds
 * anything other than words, blanks and separators, so its commands can't be read from its text.
 */
export function plainCommands(script: string, grammar: PlainGrammar): string[][] | undefined {
  const commands: string[][] = [[]];
  let at = 0;
  while (at < script.length) {
    const word = readAt(grammar.word, script, at);
    const between = word ?? readAt(grammar.separators, script, at);
    const read = between ?? readAt(grammar.blanks, script, at);
    if (read === undefined) {
      return undefined;
    }
    if (word !== undefined) {
      commands.at(-1)!.push(word);
    } else if (between !== undefined) {
      commands.push([]);
    }
    at += read.length;
  }
  return commands.filter((words) => words.length > 0);
}
