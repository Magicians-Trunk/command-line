import { plainCommands } from './plain-script.ts';
import type { PlainGrammar } from './plain-script.ts';

/** The name that starts the Windows command shell. */
export const windowsShell = 'cmd';

/** A script of plain words: nothing in it expands, redirects, escapes or groups. */
const grammar: PlainGrammar = {
  word: /(?:[^\s"&|<>()^%!,;=]|"[^"&|<>^%!\r\n]*")+/y,
  blanks: /[ \t,;=]+/y,
  separators: /[&|]+/y,
};

/** The options before the switch that starts the script, such as `/d` or `/v:off`. */
const option = /^(?:\/(?:[adqsu]|[efv]:\w+))+$/i;
/** The word with the switch that starts the script, such as `/c`, and any script text in it. */
const scriptSwitch = /^(?:\/(?:[adqsu]|[efv]:\w+))*\/[ckr](.*)$/is;

/** The words that run the command after them, past options and a title. */
const starters = new Set(['call', 'start']);
/** The words that run a command from a place that this reader can't tell. */
const hiding = new Set(['if', 'for']);

/** `word` as it stands in a command line: in quotes when it is empty or holds a blank. */
const quoted = (word: string) => (/^$|\s/.test(word) ? `"${word}"` : word);

/** The script that `args` give the shell, if they hold one. */
function scriptOf(args: string[]): string | undefined {
  const at = args.findIndex((arg) => !option.test(arg));
  const start = scriptSwitch.exec(args[at] ?? '')?.[1];
  if (start === undefined) {
    return undefined;
  }
  const words = [start, ...args.slice(at + 1)].filter((word, place) => place > 0 || word !== '');
  return words.length === 1 ? words[0] : words.map(quoted).join(' ');
}

/**
 * Each way that the shell can read the command `words`. The shell ends the name of a command at a
 * slash, and takes the quotes off a whole command line. `start` and `call` run a command from the
 * words after them.
 */
function readings(words: string[]): string[][] {
  const [name = '', ...args] = words;
  const parts = name.split(/[\s/]/);
  const ways = parts.length > 1 ? [words, [...parts, ...args]] : [words];
  return ways.flatMap((way) =>
    starters.has(way[0]!.toLowerCase()) ? way.map((_, place) => way.slice(place)) : [way],
  );
}

/**
 * The words of each command that the Windows shell runs with `args`, in each way that it can read
 * them. There are none when no script is there, or when it is more than a plain list of commands.
 */
export function windowsCommands(args: string[]): string[][] | undefined {
  const script = scriptOf(args);
  const commands = script === undefined ? undefined : plainCommands(script, grammar);
  const read = commands?.flatMap(readings);
  const hidden = read?.some(([name = '']) => hiding.has(name.toLowerCase()) || /^[@(]/.test(name));
  return hidden ? undefined : read;
}
