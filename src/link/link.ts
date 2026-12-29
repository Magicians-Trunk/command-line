/**
 * A tool's `link` command: it puts a link to the tool's command line in a bin folder, so that a shell
 * runs the tool by its name, and `--remove` takes the link away. It links the file that runs, so it
 * works the same from a release's bundle and from an installed package. Each tool defines the
 * command from {@link linkCommandParts}, with its own name.
 */
import { lstat, mkdir, readlink, realpath, rename, symlink, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, join, resolve } from 'node:path';
import type { ArgsDef, CommandContext, CommandMeta } from 'citty';
import { z } from 'zod';
import { UsageError } from '../errors/errors.ts';
import { EXIT } from '../exit-codes/exit-codes.ts';
import type { ExitCode } from '../exit-codes/exit-codes.ts';
import { printJson } from '../json/json.ts';
import { goAhead, noInput, yes } from '../questions/questions.ts';

/** What is already at the link's place. */
type Existing =
  | { kind: 'none' }
  | { kind: 'link'; pointsTo: string; ours: boolean }
  | { kind: 'file' }
  | { kind: 'folder' };

/** What the command finds before it links or removes the link, and before it changes anything. */
interface LinkPlan {
  /** The link's own path: the bin folder and the tool's name. */
  link: string;
  /** The command line's own file, which the link points at. */
  target: string;
  /** Whether the bin folder is not there, and the command makes it first. */
  makesDir: boolean;
  existing: Existing;
  /** Whether a shell finds the bin folder on its PATH. */
  onPath: boolean;
}

/** Whether a failed call to the disk failed because the path is not there. */
const notThere = (failed: unknown): boolean =>
  failed instanceof Error &&
  'code' in failed &&
  ['ENOENT', 'ENOTDIR'].includes(String(failed.code));

/** A path as it is on disk, its links followed, or as the caller gave it when it is not there. */
const real = (path: string): Promise<string> => realpath(path).catch(() => resolve(path));

/** What is at `path`, a link not followed, or none when nothing is there. */
const statsAt = (path: string) =>
  lstat(path).catch((failed: unknown) => (notThere(failed) ? undefined : Promise.reject(failed)));

/** What is at `link`, and whether a link there ends at the same file as `target`. */
async function existingAt(link: string, target: string): Promise<Existing> {
  const stats = await statsAt(link);
  if (!stats) {
    return { kind: 'none' };
  }
  if (stats.isSymbolicLink()) {
    const pointsTo = resolve(dirname(link), await readlink(link));
    return { kind: 'link', pointsTo, ours: (await real(pointsTo)) === (await real(target)) };
  }
  return stats.isDirectory() ? { kind: 'folder' } : { kind: 'file' };
}

/** Whether `dir` is one of the folders of `pathList`, a PATH's value. */
async function isOnPath(dir: string, pathList: string): Promise<boolean> {
  const wanted = await real(dir);
  for (const each of pathList.split(delimiter)) {
    if (each !== '' && (await real(each)) === wanted) {
      return true;
    }
  }
  return false;
}

/** What a link named `tool` to `target` in the bin folder `dir` finds there, before anything changes. */
async function planLink(
  tool: string,
  dir: string,
  target: string,
  pathList: string,
): Promise<LinkPlan> {
  const link = join(resolve(dir), tool);
  return {
    link,
    target: resolve(target),
    makesDir: (await statsAt(dir)) === undefined,
    existing: await existingAt(link, target),
    onPath: await isOnPath(dir, pathList),
  };
}

/**
 * How to put `dir` on the PATH for `shell`, a login shell's path such as `/bin/zsh`: the line for
 * its startup file, then a new shell or `source` of that file.
 */
function pathHint(dir: string, shell: string): string {
  const name = basename(shell);
  if (name === 'fish') {
    return `  fish_add_path ${dir}\n`;
  }
  const line = `export PATH="${dir}:$PATH"`;
  const file = { zsh: '"$HOME/.zshrc"', bash: '"$HOME/.bashrc"' }[name];
  if (!file) {
    return `  Add this line to your shell's startup file:\n    ${line}\n`;
  }
  return `  echo '${line}' >> ${file}\n  then open a new shell, or run: source ${file}\n`;
}

/** The bin folder that `link` uses when the command line gives none: `.local/bin` in the home folder. */
const defaultDir = () => join(homedir(), '.local', 'bin');

/** The schema of the whole input of a tool's `link` command. */
export const linkInput = z.object({
  dir: z.string().min(1, 'it takes a folder, not empty text').default(defaultDir),
  remove: z.boolean().default(false),
  replace: z.boolean().default(false),
  yes: z.boolean().default(false),
  'no-input': z.boolean().optional(),
  'dry-run': z.boolean().default(false),
  json: z.boolean().default(false),
  quiet: z.boolean().default(false),
});

/** The input of a tool's `link` command, as {@link linkInput} parses it. */
export type LinkInput = z.infer<typeof linkInput>;

/** What is at the link's place, as the plan tells it. */
function told(existing: Existing): string {
  if (existing.kind === 'link') {
    return `a link to ${existing.pointsTo}`;
  }
  return `a ${existing.kind}`;
}

/**
 * Puts a link to `target` at `link`, and replaces what is there in one step. When it cannot, it
 * takes its temporary link away, and throws why.
 */
async function placeLink(link: string, target: string): Promise<void> {
  const placing = `${link}.linking-${process.pid}`;
  await symlink(target, placing);
  try {
    await rename(placing, link);
  } catch (error) {
    await Promise.allSettled([unlink(placing)]);
    throw error;
  }
}

/** What a run of the command did, or with a dry run would do. */
interface LinkDone {
  written: string[];
  removed: string[];
  warnings: string[];
}

/** Says a line of what the command does. With `--json`, stdout holds the JSON alone. */
function say({ json, quiet }: LinkInput, line: string): void {
  if (!quiet) {
    (json ? process.stderr : process.stdout).write(`${line}\n`);
  }
}

/** What to know where a shell would not find the link: how to put its folder on the PATH. */
function offPath(tool: string, plan: LinkPlan): string[] {
  if (plan.onPath) {
    return [];
  }
  const dir = dirname(plan.link);
  return [
    `${dir} is not on your PATH, so a shell does not find ${tool} there. To add it:\n` +
      pathHint(dir, process.env.SHELL ?? ''),
  ];
}

/** Gives a warning on stderr, and with `--json` only in the JSON. */
function warn({ json }: LinkInput, warnings: readonly string[]): void {
  if (!json) {
    warnings.forEach((warning) => process.stderr.write(warning));
  }
}

/** Links, after it shows what it will do and asks. */
async function placeAsked(tool: string, input: LinkInput, plan: LinkPlan): Promise<LinkDone> {
  const { existing, link, target } = plan;
  const warnings = offPath(tool, plan);
  if (existing.kind === 'link' && existing.ours) {
    say(input, `Already linked: ${link} -> ${target}`);
    warn(input, warnings);
    return { written: [], removed: [], warnings };
  }
  if (existing.kind !== 'none' && !input.replace) {
    throw new UsageError(
      `There is already ${told(existing)} at ${link}. Nothing changed. ` +
        `Use --replace to replace it with a link to this ${tool}.`,
      ['replace'],
      EXIT.alreadyThere,
    );
  }
  if (plan.makesDir) {
    say(input, `Makes the folder ${dirname(link)}`);
  }
  if (existing.kind !== 'none') {
    say(input, `Replaces ${told(existing)}`);
  }
  say(input, `Links ${link} -> ${target}`);
  warn(input, warnings);
  if (!input['dry-run']) {
    await goAhead('Link it?', input);
    await mkdir(dirname(link), { recursive: true });
    await placeLink(link, target);
    say(input, `Linked ${link}`);
  }
  return { written: [link], removed: [], warnings };
}

/** Takes the link away: only one to this tool, unless `replace`. */
async function removeAsked(tool: string, input: LinkInput, plan: LinkPlan): Promise<LinkDone> {
  const { existing, link } = plan;
  if (existing.kind === 'none') {
    say(input, `Nothing to remove: there is nothing at ${link}`);
    return { written: [], removed: [], warnings: [] };
  }
  if (!(existing.kind === 'link' && existing.ours) && !input.replace) {
    throw new UsageError(
      `${link} is ${told(existing)}, not a link to this ${tool}. Nothing changed. ` +
        'Use --replace to remove it.',
      ['replace'],
      EXIT.failed,
    );
  }
  say(input, `Removes ${link}, ${told(existing)}`);
  if (!input['dry-run']) {
    await goAhead('Remove it?', input);
    await unlink(link);
    say(input, `Removed ${link}`);
  }
  return { written: [], removed: [link], warnings: [] };
}

/**
 * Runs the `link` command of `tool` on its input: it links the file of the command line that runs,
 * or with `remove` takes the link away. It shows what it will do, and asks first. With `dry-run`, it
 * only shows it. With `json`, it prints what it did as one JSON object.
 *
 * @param tool - The tool's name, which is the name of the link.
 * @param input - The command's input, as {@link linkInput} parses it.
 * @returns The exit code: done when it did what it was told.
 * @throws `UsageError` When a folder is at the link's place, or a file or another link is
 *   there and the input has no `replace`.
 * @throws `NoYesError` When nobody agreed, so the command changed nothing.
 */
export async function runLink(tool: string, input: LinkInput): Promise<ExitCode> {
  const target = await realpath(process.argv[1]!);
  const plan = await planLink(tool, resolve(input.dir), target, process.env.PATH ?? '');
  if (plan.existing.kind === 'folder') {
    throw new UsageError(`${plan.link} is a folder. Nothing changed.`, ['dir'], EXIT.alreadyThere);
  }
  const done = await (input.remove ? removeAsked : placeAsked)(tool, input, plan);
  if (input.json) {
    printJson({ target: plan.target, dryRun: input['dry-run'], ...done });
  } else if (input['dry-run']) {
    process.stderr.write('The command changed nothing, because --dry-run was given.\n');
  }
  return EXIT.done;
}

/** The arguments and options of a tool's `link` command, with the tool's name in their help. */
export const linkArgs = (tool: string) =>
  ({
    dir: {
      type: 'string',
      valueHint: 'path',
      description:
        'The bin folder for the link. If you do not give it, the folder is .local/bin in your home folder.',
    },
    remove: {
      type: 'boolean',
      description: `Remove the link, if it goes to this ${tool}.`,
    },
    ...yes,
    replace: {
      type: 'boolean',
      description:
        'Replace a different file or link at that place. With --remove, remove that file or link.',
    },
    ...noInput,
    'dry-run': {
      type: 'boolean',
      description: 'Change nothing. Print what the command would do, and ask no question.',
    },
    json: {
      type: 'boolean',
      description:
        'Print the result as JSON: the target of the link, the links that the command writes and removes, and its warnings.',
    },
    quiet: {
      type: 'boolean',
      alias: 'q',
      description:
        'Print nothing of what the command does. Warnings and errors still go to stderr.',
    },
  }) satisfies ArgsDef;

/** The arguments and options of a tool's `link` command. */
export type LinkArgs = ReturnType<typeof linkArgs>;

/** The parts of a tool's `link` command, which the tool gives to its own definition of a command. */
export interface LinkCommandParts {
  /** What the command does, for its help. */
  meta: CommandMeta;
  /** Its arguments and options. */
  args: LinkArgs;
  /** The schema of its whole input. */
  input: typeof linkInput;
  /** Runs it on its checked input. */
  run: (context: CommandContext<LinkArgs>, input: LinkInput) => Promise<ExitCode>;
}

/**
 * The parts of the `link` command of `tool`: its help, its arguments and options, the schema of
 * its input and its run. The tool defines the command from them, with its own name.
 *
 * @param tool - The tool's name, which is the name of the link and of the tool in the help.
 *
 * @example
 * ```ts
 * const link = defineInputCommand({ name: 'notes link', ...linkCommandParts('notes') });
 * ```
 */
export const linkCommandParts = (tool: string): LinkCommandParts => ({
  meta: {
    description:
      `Put a link to this ${tool} in a bin folder, so that a shell runs it by its name. ` +
      `The link goes to the file of this ${tool}, from a release or an installed package. ` +
      'The command prints the link and its target, and asks first. ' +
      'If the folder is not on your PATH, the command tells you how to add it.',
  },
  args: linkArgs(tool),
  input: linkInput,
  run: (_context, input) => runLink(tool, input),
});
