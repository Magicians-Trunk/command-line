import { plainCommands, unquoted } from './plain-script.ts';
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

/** The switches of `start` that take the next word, such as `/d C:\Temp`. */
const startValue = /^\/(?:d|node|affinity|machine)$/i;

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

/** The words after a title, if the first of `words` is one: `start` takes a word in quotes as it. */
const pastTitle = (words: string[]) => (words[0]?.startsWith('"') ? words.slice(1) : words);

/**
 * Each way that `start` can read the words after it: a command past a title and the switches. A word
 * in quotes after the switches can be the title or the command.
 */
function started(args: string[]): string[][] {
  let rest = pastTitle(args);
  while (rest[0]?.startsWith('/')) {
    rest = rest.slice(startValue.test(rest[0]) ? 2 : 1);
  }
  return [rest, pastTitle(rest)];
}

/** Each command that `words` runs through `call` and `start`, or `words` itself. */
function behindStarter(words: string[]): string[][] {
  const [name = '', ...args] = words;
  const starter = unquoted(name).toLowerCase();
  if (starter === 'start') {
    return started(args).flatMap(readings);
  }
  return starter === 'call' ? readings(args) : [words];
}

/**
 * Each way that the shell can read the command `words`, which have their quotes. The shell ends the
 * name of a command at a slash. `call` and `start` run the command after them.
 */
function readings(words: string[]): string[][] {
  const [name = '', ...args] = words;
  const [, short, switches] = /^((?:[^"/]|"[^"]*")+)(\/.*)$/.exec(name) ?? [];
  const ways = short === undefined ? [words] : [words, [short, switches!, ...args]];
  return ways.flatMap(behindStarter);
}

/** Each script that the shell can read in `script`: it can take off the first and the last quote. */
const scriptsIn = (script: string) =>
  script.startsWith('"') ? [script, script.slice(1).replace(/"(?=[^"]*$)/, '')] : [script];

/**
 * The words of each command that the Windows shell runs with `args`, in each way that it can read
 * them. There are none when no script is there, or when it is more than a plain list of commands.
 */
export function windowsCommands(args: string[]): string[][] | undefined {
  if (args.length === 1 && args[0] === '/?') {
    return [];
  }
  const script = scriptOf(args);
  if (script === undefined) {
    return undefined;
  }
  const commands: string[][] = [];
  for (const each of scriptsIn(script)) {
    const read = plainCommands(each, grammar);
    if (read === undefined) {
      return undefined;
    }
    commands.push(...read.flatMap(readings).map((words) => words.map(unquoted)));
  }
  const hidden = commands.some(
    ([name = '']) => hiding.has(name.toLowerCase()) || /^[@(]/.test(name),
  );
  return hidden ? undefined : commands;
}
