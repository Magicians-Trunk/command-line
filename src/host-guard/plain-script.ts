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

/**
 * The words of each command in `script`, without their quotes. There are none when the script holds
 * anything other than words, blanks and separators, so its commands can't be read from its text.
 */
export function plainCommands(script: string, grammar: PlainGrammar): string[][] | undefined {
  const commands: string[][] = [[]];
  let at = 0;
  const read = (pattern: RegExp): string | undefined => {
    pattern.lastIndex = at;
    const found = pattern.exec(script)?.[0];
    at += found?.length ?? 0;
    return found;
  };
  while (at < script.length) {
    const word = read(grammar.word);
    if (word !== undefined) {
      commands.at(-1)!.push(word.replace(quotes, '$1$2'));
    } else if (read(grammar.separators) !== undefined) {
      commands.push([]);
    } else if (read(grammar.blanks) === undefined) {
      return undefined;
    }
  }
  return commands.filter((words) => words.length > 0);
}
