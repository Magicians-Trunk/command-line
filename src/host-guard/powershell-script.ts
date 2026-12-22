import { readAt } from './read-at.ts';

/** The names that start PowerShell. */
export const powershellNames = new Set(['powershell', 'pwsh']);

/** The switches PowerShell may take before `-Command`, which leave the script as it is. */
const plainSwitches = new Set(['-noprofile', '-noninteractive']);

/** A command's name, such as `Get-Process`. */
const commandName = /[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*/y;
/** A parameter's name, such as `-LocalPort`. */
const parameter = /-[A-Za-z][A-Za-z0-9]*/y;
/** A word with nothing in it that PowerShell expands, such as `443` or `Listen`. */
const bareWord = /[A-Za-z0-9_.,:\\/+-]+/y;
/** A variable, such as `$_`. */
const variable = /\$[A-Za-z_][A-Za-z0-9_]*/y;
/** A property of a value, such as `.OwningProcess`. */
const property = /\.[A-Za-z_][A-Za-z0-9_]*/y;
/**
 * A string in single quotes, which PowerShell never expands. A curly single quote closes it too, so
 * a string with one is not read.
 */
const singleQuoted = /'(?:[^'\u2018-\u201B]|'')*'/y;
/** What a string in double quotes can't hold: an escape, or a curly double quote, which closes it. */
const unreadableInDoubleQuotes = /[`\u201C-\u201E]/;
/** The blanks between the parts of one command. */
const blanks = /[ \t]*/y;
/** What goes between two statements. PowerShell takes a carriage return on its own as a new line. */
const separators = /[ \t\r\n;]*/y;
/** The parameters of `ForEach-Object` that take a block. */
const blockParameter = /-(?:Begin|Process|End)(?![A-Za-z0-9])/iy;

/** What ends one part of a command: a blank, the next command in its pipeline, or its statement. */
const partEnds = new Set([' ', '\t', '\r', '|', ';', '\n', ')', '}']);
/** What ends one statement. */
const statementEnds = new Set([';', '\r', '\n']);

/** A script that this reader can't read as a plain list of commands. */
class Unreadable extends Error {}

/** Reads a plain script, part by part, and keeps the name of each command it runs. */
class ScriptReader {
  /** The names of the commands, in the order the script runs them. */
  readonly names: string[] = [];
  private readonly script: string;
  private at = 0;

  constructor(script: string) {
    this.script = script;
  }

  /** Reads what `pattern` matches here, if anything, and moves past it. */
  private read(pattern: RegExp): string | undefined {
    const found = readAt(pattern, this.script, this.at);
    this.at += found?.length ?? 0;
    return found;
  }

  /** Fails unless the part just read ends here. */
  private partEnded(): void {
    const next = this.script[this.at];
    if (next !== undefined && !partEnds.has(next)) {
      throw new Unreadable();
    }
  }

  /** Statements up to `close`, past it, or to the end of the script when there is no `close`. */
  statements(close?: string): void {
    for (this.read(separators); this.script[this.at] !== close; this.read(separators)) {
      if (this.script[this.at] === undefined) {
        throw new Unreadable();
      }
      this.pipeline();
      const next = this.script[this.at];
      if (next !== undefined && next !== close && !statementEnds.has(next)) {
        throw new Unreadable();
      }
    }
    if (close) {
      this.at += 1;
    }
  }

  /** Commands joined by `|`. */
  private pipeline(): void {
    this.oneCommand();
    this.read(blanks);
    while (this.script[this.at] === '|') {
      this.at += 1;
      this.read(blanks);
      this.oneCommand();
      this.read(blanks);
    }
  }

  /** A string in double quotes, with each `$( )` in it read as statements. */
  private doubleQuoted(): void {
    this.at += 1;
    for (let next = this.script[this.at]; next !== '"'; next = this.script[this.at]) {
      if (next === undefined || unreadableInDoubleQuotes.test(next)) {
        throw new Unreadable();
      }
      if (this.script.startsWith('$(', this.at)) {
        this.at += 2;
        this.statements(')');
      } else {
        this.at += 1;
      }
    }
    this.at += 1;
  }

  /** A value, if one starts here: a quoted string, a variable, or statements in brackets. */
  private value(): boolean {
    const next = this.script[this.at];
    if (next === '"') {
      this.doubleQuoted();
    } else if (this.script.startsWith('$(', this.at)) {
      this.at += 2;
      this.statements(')');
    } else if (next === '(' || next === '{') {
      this.at += 1;
      this.statements(next === '(' ? ')' : '}');
    } else if (this.read(singleQuoted) === undefined && this.read(variable) === undefined) {
      return false;
    }
    while (this.read(property) !== undefined) {
      // Each read moves past one property.
    }
    this.partEnded();
    return true;
  }

  /**
   * One argument of `ForEach-Object`: a block, or the parameter before it. Any other word can name a
   * method, which PowerShell calls on each object, such as `ForEach-Object Kill`.
   */
  private block(): void {
    if (this.read(blockParameter) !== undefined) {
      this.partEnded();
    } else if (this.script[this.at] !== '{' || !this.value() || this.script[this.at - 1] !== '}') {
      throw new Unreadable();
    }
  }

  /** One argument of any other command: a value, a parameter or a bare word. */
  private argument(): void {
    if (!this.value()) {
      if (this.read(parameter) === undefined && this.read(bareWord) === undefined) {
        throw new Unreadable();
      }
      this.partEnded();
    }
  }

  /** One command and its arguments, or a value on its own. */
  private oneCommand(): void {
    if (this.value()) {
      return;
    }
    const name = this.read(commandName);
    if (name === undefined) {
      throw new Unreadable();
    }
    this.names.push(name);
    const takesBlocks = name.toLowerCase() === 'foreach-object';
    this.partEnded();
    this.read(blanks);
    for (
      let next = this.script[this.at];
      next !== undefined && !partEnds.has(next);
      next = this.script[this.at]
    ) {
      if (takesBlocks) {
        this.block();
      } else {
        this.argument();
      }
      this.read(blanks);
    }
  }
}

/**
 * The names of the commands a `powershell` command line runs, read from its `-Command` script, or
 * nothing when the script is more than a plain list of commands. A plain script has commands,
 * pipelines, parameters, words, quoted strings, variables and their properties, and blocks and
 * parentheses that hold more of the same. It has no types, static members, method calls,
 * assignments, redirections, call operators, escapes, comments or curly quotes, and its
 * `ForEach-Object` takes only blocks.
 */
export function powershellCommands(args: string[]): string[] | undefined {
  const command = args.findIndex((arg) => !plainSwitches.has(arg.toLowerCase()));
  if (args[command]?.toLowerCase() !== '-command') {
    return undefined;
  }
  const reader = new ScriptReader(args.slice(command + 1).join(' '));
  try {
    reader.statements();
    return reader.names;
  } catch {
    return undefined;
  }
}
