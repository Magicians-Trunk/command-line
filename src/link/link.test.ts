import { PassThrough } from 'node:stream';
import { join } from 'node:path';
import type { CommandContext } from 'citty';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { MockInstance } from 'vite-plus/test';
import { defineCommand } from '../commands/commands.ts';
import { EXIT } from '../exit-codes/exit-codes.ts';
import { guardHost } from '../host-guard/host-guard.ts';
import { checkInput } from '../input/input.ts';
import { runCommandLine } from '../run/run.ts';
import type { GroupedTool } from '../tool/tool.ts';
import { linkCommandParts } from './link.ts';
import type { LinkArgs } from './link.ts';

// The disk is in memory: no test reaches a folder of the host, its PATH or its shell's files.
vi.mock('node:fs/promises', async () => {
  const { memoryNodeFs } = await import('@magicians/filesystem/memory-node-fs');
  return memoryNodeFs().promises;
});

const fs = await import('node:fs/promises');

/** The made-up tool's name, and so the link's. */
const TOOL = 'notes';

/** The parts of the made-up tool's `link` command. */
const parts = linkCommandParts(TOOL);

/** Runs `link` on its input as the schema checks it. */
const runParts = (context: CommandContext<LinkArgs>) =>
  parts.run(context, checkInput(`${TOOL} link`, parts.input, context.args, parts.args));

/** A made-up tool with a `link` command. */
const notes: GroupedTool = {
  name: TOOL,
  description: 'Read notes.',
  groups: [
    {
      title: 'Setup',
      commands: { link: defineCommand({ meta: parts.meta, args: parts.args, run: runParts }) },
    },
  ],
  examples: {},
  errors: [],
};

let count = 0;
let root: string;
let bin: string;
let target: string;
let written: { stdout: MockInstance; stderr: MockInstance };
const kept = {
  argv: process.argv[1],
  stdinTty: process.stdin.isTTY,
  stderrTty: process.stderr.isTTY,
};

beforeAll(() => {
  guardHost(() => undefined);
});

beforeEach(async () => {
  count += 1;
  root = `/home-${count}`;
  bin = join(root, 'bin');
  target = join(root, 'release', 'notes.mjs');
  await fs.mkdir(join(root, 'release'), { recursive: true });
  await fs.writeFile(target, '#!/usr/bin/env node\n');
  process.argv[1] = target;
  vi.stubEnv('PATH', bin);
  vi.stubEnv('SHELL', '/bin/zsh');
  vi.stubEnv('HOME', root);
  written = {
    stdout: vi.spyOn(process.stdout, 'write').mockReturnValue(true),
    stderr: vi.spyOn(process.stderr, 'write').mockReturnValue(true),
  };
  atTerminal(undefined);
});

afterEach(() => {
  process.argv[1] = kept.argv!;
  process.stdin.isTTY = kept.stdinTty;
  process.stderr.isTTY = kept.stderrTty;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/** Puts the run at a terminal where the person answers `answer`, or at none when it is undefined. */
function atTerminal(answer: string | undefined): void {
  const there = answer !== undefined;
  const input = Object.assign(new PassThrough(), { isTTY: there });
  if (there) {
    input.write(`${answer}\n`);
  }
  const withStdin: { readonly stdin: NodeJS.ReadableStream } = process;
  vi.spyOn(withStdin, 'stdin', 'get').mockReturnValue(input);
  process.stderr.isTTY = there;
}

/** What a stream was written, as one text. */
const text = (stream: MockInstance) => stream.mock.calls.map(([chunk]) => String(chunk)).join('');

/** Runs `notes link <rawArgs>`, with what it wrote. */
async function link(...rawArgs: string[]) {
  const exit = await runCommandLine(notes, ['link', ...rawArgs]);
  return { stdout: text(written.stdout), stderr: text(written.stderr), exit };
}

const linkPath = () => join(bin, TOOL);

describe('a tool’s link command', () => {
  it('makes the bin folder and links the tool there, saying so first', async () => {
    const { stdout, stderr, exit } = await link('--dir', bin, '--yes');
    expect(stdout).toBe(
      `Makes the folder ${bin}\nLinks ${linkPath()} -> ${target}\nLinked ${linkPath()}\n`,
    );
    expect(stderr).toBe('');
    expect(exit).toBe(EXIT.done);
    expect(await fs.readlink(linkPath())).toBe(target);
  });

  it('links into .local/bin in the home folder when no folder is given, and says how to put it on the PATH', async () => {
    vi.stubEnv('PATH', undefined);
    vi.stubEnv('SHELL', undefined);
    const local = join(root, '.local', 'bin');
    const { stderr } = await link('--yes');
    expect(await fs.readlink(join(local, TOOL))).toBe(target);
    expect(stderr).toBe(
      `${local} is not on your PATH, so a shell does not find notes there. To add it:\n` +
        `  Add this line to your shell's startup file:\n    export PATH="${local}:$PATH"\n`,
    );
  });

  it('gives the line for zsh, bash and fish, each in its own way', async () => {
    vi.stubEnv('PATH', '');
    const line = `export PATH="${bin}:$PATH"`;
    expect((await link('--dir', bin, '--yes')).stderr).toContain(
      `  echo '${line}' >> "$HOME/.zshrc"\n  then open a new shell, or run: source "$HOME/.zshrc"\n`,
    );
    vi.stubEnv('SHELL', '/usr/bin/bash');
    expect((await link('--dir', bin)).stderr).toContain(`>> "$HOME/.bashrc"`);
    vi.stubEnv('SHELL', '/usr/bin/fish');
    expect((await link('--dir', bin)).stderr).toContain(`  fish_add_path ${bin}\n`);
  });

  it('finds the bin folder on the PATH through a link, and skips an empty entry', async () => {
    await fs.mkdir(bin);
    const other = join(root, 'other');
    await fs.symlink(bin, other);
    vi.stubEnv('PATH', `::${other}`);
    expect((await link('--dir', bin, '--yes')).stderr).toBe('');
  });

  it('says it is already linked when the link ends at this tool, through another link too', async () => {
    const through = join(root, 'through.mjs');
    await fs.symlink(target, through);
    await fs.mkdir(bin);
    await fs.symlink(through, linkPath());
    const { stdout, exit } = await link('--dir', bin);
    expect(stdout).toBe(`Already linked: ${linkPath()} -> ${target}\n`);
    expect(exit).toBe(EXIT.done);
  });

  it('never replaces a link that points elsewhere without --replace, and replaces it with it', async () => {
    await fs.mkdir(bin);
    await fs.symlink('/elsewhere', linkPath());
    expect(await link('--dir', bin, '--yes')).toMatchObject({ exit: EXIT.alreadyThere });
    expect(text(written.stderr)).toContain(
      `There is already a link to /elsewhere at ${linkPath()}. Nothing changed. Use --replace to replace it with a link to this notes.`,
    );
    const { stdout } = await link('--dir', bin, '--yes', '--replace');
    expect(stdout).toContain(`Replaces a link to /elsewhere\nLinks ${linkPath()} -> ${target}\n`);
    expect(await fs.readlink(linkPath())).toBe(target);
  });

  it('never replaces a file without --replace, and never a folder', async () => {
    await fs.mkdir(bin);
    await fs.writeFile(linkPath(), 'other\n');
    expect((await link('--dir', bin, '--yes')).exit).toBe(EXIT.alreadyThere);
    expect(await fs.readFile(linkPath(), 'utf8')).toBe('other\n');
    await fs.rm(linkPath());
    await fs.mkdir(linkPath());
    expect((await link('--dir', bin, '--yes', '--replace')).exit).toBe(EXIT.alreadyThere);
    expect(text(written.stderr)).toContain(`${linkPath()} is a folder. Nothing changed.`);
  });

  it('stops where the bin folder is a file, and changes nothing', async () => {
    await fs.writeFile(bin, 'a file\n');
    expect((await link('--dir', bin, '--yes')).exit).not.toBe(EXIT.done);
    expect(await fs.readFile(bin, 'utf8')).toBe('a file\n');
  });

  it('stops where it cannot read the bin folder, and changes nothing', async () => {
    await fs.mkdir(bin);
    await fs.chmod(bin, 0);
    const { stderr, exit } = await link('--dir', bin, '--yes');
    expect(stderr).toContain(`You do not have permission to use ${bin}`);
    expect(exit).not.toBe(EXIT.done);
    await fs.chmod(bin, 0o755);
    expect(await fs.readdir(bin)).toEqual([]);
  });

  it('asks on the terminal, and links on a yes', async () => {
    atTerminal('yes');
    const { stderr } = await link('--dir', bin);
    expect(stderr).toContain('Link it? [y/N] ');
    expect(await fs.readlink(linkPath())).toBe(target);
  });

  it('changes nothing on a no at the terminal, and fails', async () => {
    atTerminal('n');
    const { stderr, exit } = await link('--dir', bin);
    expect(stderr).toContain('Nothing changed, because the answer was no.');
    expect(exit).toBe(EXIT.failed);
    await expect(fs.lstat(bin)).rejects.toThrow('ENOENT');
  });

  it('does not ask with --no-input, even at a terminal, and changes nothing', async () => {
    atTerminal('yes');
    const { stderr, exit } = await link('--dir', bin, '--no-input');
    expect(stderr).toContain('Nothing changed, because --no-input turns off the question.');
    expect(exit).toBe(EXIT.failed);
    await expect(fs.lstat(bin)).rejects.toThrow('ENOENT');
  });

  it('leaves nothing of its own in the bin folder when it cannot put the link there', async () => {
    await fs.mkdir(bin);
    vi.spyOn(fs, 'rename').mockRejectedValue(new Error('rename EIO'));
    const { stderr, exit } = await link('--dir', bin, '--yes');
    expect(stderr).toContain('rename EIO');
    expect(exit).toBe(EXIT.failed);
    expect(await fs.readdir(bin)).toEqual([]);
  });

  it('refuses an empty --dir, which names no folder, and changes nothing', async () => {
    const { stderr, exit } = await link('--dir=', '--yes');
    expect(stderr).toContain('--dir is wrong: it takes a folder, not empty text.');
    expect(exit).toBe(EXIT.usage);
  });
});

describe('a tool’s link command with --remove', () => {
  it('removes a link to this tool, and leaves its target', async () => {
    await link('--dir', bin, '--yes');
    const { stdout } = await link('--dir', bin, '--remove', '--yes');
    expect(stdout).toContain(`Removes ${linkPath()}, a link to ${target}\nRemoved ${linkPath()}\n`);
    await expect(fs.lstat(linkPath())).rejects.toThrow('ENOENT');
    expect(await fs.readFile(target, 'utf8')).toBe('#!/usr/bin/env node\n');
  });

  it('says there is nothing to remove', async () => {
    const { stdout, exit } = await link('--dir', bin, '--remove');
    expect(stdout).toBe(`Nothing to remove: there is nothing at ${linkPath()}\n`);
    expect(exit).toBe(EXIT.done);
  });

  it('keeps the link without --yes when there is no terminal to ask', async () => {
    await link('--dir', bin, '--yes');
    const { stderr, exit } = await link('--dir', bin, '--remove');
    expect(stderr).toContain('Nothing changed, because there is no terminal for the question.');
    expect(exit).toBe(EXIT.failed);
    expect(await fs.readlink(linkPath())).toBe(target);
  });

  it('removes a file that is not its link only with --replace', async () => {
    await fs.mkdir(bin);
    await fs.writeFile(linkPath(), 'other\n');
    const { stderr, exit } = await link('--dir', bin, '--remove', '--yes');
    expect(stderr).toContain(
      `${linkPath()} is a file, not a link to this notes. Nothing changed. Use --replace to remove it.`,
    );
    expect(exit).toBe(EXIT.failed);
    const { stdout } = await link('--dir', bin, '--remove', '--replace', '--yes');
    expect(stdout).toContain(`Removes ${linkPath()}, a file\nRemoved ${linkPath()}\n`);
  });

  it('changes nothing with --dry-run, asks nothing, and says what it would do', async () => {
    const { stdout, stderr, exit } = await link('--dir', bin, '--dry-run');
    expect(exit).toBe(EXIT.done);
    expect(stdout).toContain(`Links ${linkPath()} -> ${target}\n`);
    expect(stderr).toContain('The command changed nothing, because --dry-run was given.\n');
    await expect(fs.readlink(linkPath())).rejects.toThrow('ENOENT');
  });

  it('removes nothing with --remove and --dry-run', async () => {
    await link('--dir', bin, '--yes');
    const { stdout, exit } = await link('--dir', bin, '--remove', '--dry-run');
    expect(exit).toBe(EXIT.done);
    expect(stdout).toContain(`Removes ${linkPath()}, a link to ${target}\n`);
    expect(await fs.readlink(linkPath())).toBe(target);
  });

  it('prints what it did as JSON alone on stdout, with the warnings in it', async () => {
    vi.stubEnv('PATH', '/elsewhere');
    const { stdout, stderr } = await link('--dir', bin, '--yes', '--json');
    expect(JSON.parse(stdout)).toEqual({
      target,
      dryRun: false,
      written: [linkPath()],
      removed: [],
      warnings: [expect.stringContaining('is not on your PATH')],
    });
    expect(stderr).toContain(`Linked ${linkPath()}\n`);
    expect(stderr).not.toContain('is not on your PATH');
  });

  it('says nothing on stdout with --quiet', async () => {
    const { stdout, exit } = await link('--dir', bin, '--yes', '--quiet');
    expect(stdout).toBe('');
    expect(exit).toBe(EXIT.done);
    expect(await fs.readlink(linkPath())).toBe(target);
  });
});
