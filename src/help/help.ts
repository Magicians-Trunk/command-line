/**
 * `--help`: what a command does, its usage, examples, arguments and options, and its exit codes.
 * The help of the tool itself is short: each command's first sentence, in help groups. So a reader
 * loads a command's whole help only when the reader needs it.
 */
import { styleText } from 'node:util';
import type { ArgDef, CommandDef, SubCommandsDef } from 'citty';
import { argsOf, formOf, requiredOf } from '../commands/command-args.ts';
import { resolve, written } from '../commands/commands.ts';
import { EXIT_MEANINGS } from '../exit-codes/exit-codes.ts';
import type { ExitCode } from '../exit-codes/exit-codes.ts';
import { ownValue } from '../nearest/nearest.ts';
import type { Tool } from '../tool/tool.ts';

/** The width that the help wraps its text to. */
const WIDTH = 80;

/** A stream that the help goes to. */
export type HelpStream = NodeJS.WritableStream;

/**
 * A heading, bold where `stream` is a terminal that shows it and colour is on. Off a terminal, such
 * as in a file or a pipe, it is plain, even when `FORCE_COLOR` turns colour on.
 */
const heading = (text: string, stream: HelpStream) =>
  'isTTY' in stream && stream.isTTY === true ? styleText('bold', text, { stream }) : text;

/**
 * `text` in lines no wider than `WIDTH`, each after `indent`. A word that is wider has a line of its
 * own. Each gap keeps its spaces, unless the line breaks there.
 */
function wrap(text: string, indent: string): string[] {
  const [first = '', ...parts] = text.split(/( +)/);
  const lines: string[] = [];
  let line = first;
  for (let at = 0; at < parts.length; at += 2) {
    const [gap, word] = [parts[at]!, parts[at + 1]!];
    if (indent.length + line.length + gap.length + word.length > WIDTH) {
      lines.push(`${indent}${line}`);
      line = word;
    } else {
      line = `${line}${gap}${word}`;
    }
  }
  if (line !== '') {
    lines.push(`${indent}${line}`);
  }
  return lines;
}

/** A command's first sentence, which the list of commands shows. */
function summaryOf(description: string) {
  const end = description.indexOf('. ');
  return end === -1 ? description : description.slice(0, end + 1);
}

/** What follows a command's first sentence. */
function restOf(description: string) {
  const end = description.indexOf('. ');
  return end === -1 ? '' : description.slice(end + 2);
}

/** Whether a command requires an argument or option. */
type Requires = (key: string, arg: ArgDef) => boolean;

/** The usage line: the command, its arguments, its required options, then the rest. */
function usageLine(
  name: string,
  args: [string, ArgDef][],
  hasCommands: boolean,
  requires: Requires,
): string {
  const positionals = args
    .filter(([, arg]) => arg.type === 'positional')
    .map(([key, arg]) =>
      requires(key, arg) ? `<${written(key, arg)}>` : `[${written(key, arg)}]`,
    );
  const options = args.filter(([, arg]) => arg.type !== 'positional');
  const required = options.filter(([k, a]) => requires(k, a)).map(([k, a]) => formOf(k, a));
  const more = options.some(([k, a]) => !requires(k, a)) ? ['[options]'] : [];
  return [name, ...(hasCommands ? ['<command>'] : []), ...positionals, ...required, ...more].join(
    ' ',
  );
}

/** The lines of an argument or option: its form, a mark when the command requires it, then what it is. */
function argumentLines(form: string, arg: ArgDef, required: boolean): string[] {
  return [`  ${form}${required ? '  (required)' : ''}`, ...wrap(arg.description ?? '', '      ')];
}

/** A command that a listing names: its name, its first sentence, and whether it is hidden. */
interface Listed {
  key: string;
  summary: string;
  hidden: boolean;
}

/** One command of a group, by its key, as a listing names it. */
async function listedCommand([key, sub]: [string, SubCommandsDef[string]]): Promise<Listed> {
  const meta = await resolve((await resolve(sub)).meta ?? {});
  return { key, summary: summaryOf(meta.description ?? ''), hidden: meta.hidden === true };
}

/** Each command of a help group or a command group, as a listing names it. */
const listedOf = (commands: SubCommandsDef): Promise<Listed[]> =>
  Promise.all(Object.entries(commands).map(listedCommand));

/** The columns before a summary that wraps: two that indent its key, and two between. */
const summaryMargin = 4;

/**
 * Each command of a help group or a command group: its name and its first sentence. A hidden
 * command is there only with `all`.
 */
async function commandLines(commands: SubCommandsDef, all: boolean): Promise<string[]> {
  const entries = (await listedOf(commands)).filter(({ hidden }) => all || !hidden);
  if (entries.length === 0) {
    return [];
  }
  const width = Math.max(...entries.map(({ key }) => key.length));
  return entries.flatMap(({ key, summary }) => {
    const [first = '', ...more] = wrap(summary, ' '.repeat(width + summaryMargin));
    return [`  ${key.padEnd(width)}  ${first.trimStart()}`, ...more];
  });
}

/** A line for each hidden command, which says that `--all` lists it. None with `all`. */
async function hiddenLines(commands: SubCommandsDef[], all: boolean): Promise<string[]> {
  if (all) {
    return [];
  }
  const listed = (await Promise.all(commands.map(listedOf))).flat();
  return listed
    .filter(({ hidden }) => hidden)
    .flatMap(({ key, summary }) =>
      wrap(`--all also lists ${key}${summary ? `: ${summary.replace(/\.$/, '')}` : ''}.`, ''),
    );
}

/** Whether a command, or a command under it, is hidden: then `--all` lists it. */
export async function hidesCommands(command: CommandDef): Promise<boolean> {
  const commands = await resolve(command.subCommands);
  if (!commands) {
    return false;
  }
  if ((await listedOf(commands)).some(({ hidden }) => hidden)) {
    return true;
  }
  for (const sub of Object.values(commands)) {
    if (await hidesCommands(await resolve(sub))) {
      return true;
    }
  }
  return false;
}

/**
 * The commands of a help group, by their whole names under it. Each command of a command group
 * takes the place of the group, down to the commands that run. A hidden command group stays one
 * command, unless `all` lists each command in it.
 */
async function byWholeName(
  commands: SubCommandsDef,
  all: boolean,
  above = '',
): Promise<SubCommandsDef> {
  const listed: SubCommandsDef = {};
  for (const [key, sub] of Object.entries(commands)) {
    const def = await resolve(sub);
    const subCommands = await resolve(def.subCommands);
    const hidden = (await resolve(def.meta ?? {})).hidden === true;
    if (subCommands && (all || !hidden)) {
      Object.assign(listed, await byWholeName(subCommands, all, `${above}${key} `));
    } else {
      listed[`${above}${key}`] = def;
    }
  }
  return listed;
}

/** One exit code with what it means, wrapped under the code. */
function exitCodeLines([code, meaning]: [string, string]): string[] {
  const [first = '', ...more] = wrap(meaning, '     ');
  return [`  ${code}  ${first.trimStart()}`, ...more];
}

/** The exit codes, each with what it means. */
const exitLines = () => Object.entries(EXIT_MEANINGS).flatMap(exitCodeLines);

/** Each exit code in a few words, as a command's own help gives them. */
const SHORT_MEANINGS: Record<ExitCode, string> = {
  0: 'done',
  1: 'failed',
  2: 'usage error',
  3: 'not found',
  4: 'permission denied',
  5: 'conflict',
  6: 'difference found',
  7: 'already there',
};

/** The exit codes on one line, as a command's own help gives them. */
const exitLine = ({ name }: Tool) =>
  `Exit codes: ${Object.entries(SHORT_MEANINGS)
    .map(([code, meaning]) => `${code} ${meaning}`)
    .join(', ')}. Run ${name} --help to see what each one means.`;

/** The examples of a command, each what it does, then the command line, under their heading. */
function exampleLines({ examples }: Tool, name: string, stream: HelpStream): string[] {
  const lines = (ownValue(examples, name) ?? []).flatMap(([about, line]) => [
    `  ${about}`,
    `    ${line}`,
    '',
  ]);
  return lines.length > 0 ? [heading('Examples:', stream), ...lines] : [];
}

/** The exit codes under their heading, as the help of the tool itself gives them. */
const exitSection = (stream: HelpStream) => [heading('Exit codes:', stream), ...exitLines()];

/** The help of a tool itself, for `stream`: what it does, examples, its commands in help groups, and more. */
export async function toolHelp(tool: Tool, stream: HelpStream, all = false): Promise<string> {
  const { name, description, groups, tellVersion, command } = tool;
  if (command?.run) {
    return helpText(tool, { ...command, meta: { name, description } }, stream);
  }
  const lines = [
    `${name}: ${description}`,
    '',
    `${heading('Usage:', stream)} ${name} <command> [arguments] [options]`,
    '',
    ...exampleLines(tool, name, stream),
  ];
  const listings = await Promise.all(
    groups.map(async ({ title, commands, wholeNames }) => ({
      title,
      commands: wholeNames ? await byWholeName(commands, all) : commands,
    })),
  );
  for (const { title, commands } of listings) {
    const listed = await commandLines(commands, all);
    if (listed.length > 0) {
      lines.push(heading(`${title}:`, stream), ...listed, '');
    }
  }
  const hidden = await hiddenLines(
    listings.map(({ commands }) => commands),
    all,
  );
  if (hidden.length > 0) {
    lines.push(...hidden, '');
  }
  lines.push(
    heading('Options:', stream),
    '  -h, --help  Print help. After a command, print the help of that command.',
    ...(tellVersion ? [`  --version   Print the version of ${name}.`] : []),
    '',
    ...wrap(
      'A command that takes --json prints its result as JSON on stdout. With --json, an error is one line of JSON on stderr.',
      '',
    ),
    '',
    ...exitSection(stream),
    '',
    `Run ${name} <command> --help to see the arguments and options of a command.`,
    ...(tool.bugs ? [`Report a bug: ${tool.bugs}`] : []),
  );
  return `${lines.join('\n')}\n`;
}

/**
 * How a command's help ends. A command group says where the help of its commands is. Any other
 * command gives its exit codes on one line. The tool itself gives them in full, with where to
 * report a bug.
 */
function endLines(tool: Tool, name: string, hasCommands: boolean, stream: HelpStream): string[] {
  if (hasCommands) {
    return [`Run ${name} <command> --help to see the arguments and options of a command.`];
  }
  if (name !== tool.name) {
    return wrap(exitLine(tool), '');
  }
  return [...exitSection(stream), ...(tool.bugs ? ['', `Report a bug: ${tool.bugs}`] : [])];
}

/** The whole help of one of a tool's commands, or of a tool that is one command, for `stream`. */
export async function helpText(
  tool: Tool,
  command: CommandDef,
  stream: HelpStream,
  all = false,
): Promise<string> {
  const { name = tool.name, description = '' } = await resolve(command.meta ?? {});
  const args = Object.entries(await argsOf(command));
  const subCommands = await resolve(command.subCommands);
  const requires = requiredOf(command);
  const lines = [
    `${name}: ${summaryOf(description)}`,
    '',
    `${heading('Usage:', stream)} ${usageLine(name, args, subCommands !== undefined, requires)}`,
    '',
  ];
  const rest = restOf(description);
  if (rest !== '') {
    lines.push(...wrap(rest, ''), '');
  }
  lines.push(...exampleLines(tool, name, stream));
  if (subCommands) {
    lines.push(heading('Commands:', stream), ...(await commandLines(subCommands, all)), '');
    const hidden = await hiddenLines([subCommands], all);
    if (hidden.length > 0) {
      lines.push(...hidden, '');
    }
  }
  const positionals = args.filter(([, arg]) => arg.type === 'positional');
  if (positionals.length > 0) {
    lines.push(heading('Arguments:', stream));
    for (const [key, arg] of positionals) {
      lines.push(...argumentLines(formOf(key, arg), arg, requires(key, arg)));
    }
    lines.push('');
  }
  const options = args.filter(([, arg]) => arg.type !== 'positional');
  lines.push(heading('Options:', stream));
  for (const [key, arg] of options) {
    lines.push(...argumentLines(formOf(key, arg), arg, requires(key, arg)));
  }
  lines.push('  -h, --help', '      Print this help.');
  if (name === tool.name && tool.tellVersion) {
    lines.push('  --version', `      Print the version of ${name}.`);
  }
  lines.push('', ...endLines(tool, name, subCommands !== undefined, stream));
  return `${lines.join('\n')}\n`;
}
