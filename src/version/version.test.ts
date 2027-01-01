import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { MockInstance } from 'vite-plus/test';
import { release } from '@magicians/config/release';
import { EXIT } from '../exit-codes/exit-codes.ts';
import { tellVersionOf, versionOf } from './version.ts';

// The disk is in memory: a made-up package and release, and nothing of the host's.
vi.mock('node:fs', async () => {
  const { memoryNodeFs } = await import('@magicians/filesystem/memory-node-fs');
  return memoryNodeFs().fs;
});

/** Answers git, vp and tar as each would for a release of the made-up package at `options.cwd`. */
function answer(command: string, args: readonly string[], options: { cwd: string }): string {
  const line = [command, ...args].join(' ');
  if (line === 'git rev-parse --show-toplevel') {
    return `${options.cwd}\n`;
  }
  if (line === 'git rev-parse --short HEAD') {
    return 'abc1234\n';
  }
  if (command === 'vp' && args[0] === 'pm') {
    fs.writeFileSync(join(args[3]!, 'notes-1.2.3.tgz'), '');
  }
  if (command === 'vp' && args[0] === 'pack') {
    fs.mkdirSync(args[2]!, { recursive: true });
  }
  return command === 'tar' ? 'package/LICENSE\npackage/NOTICE\n' : '';
}

// The release runs no tool: each answers as it would.
vi.mock('node:child_process', () => ({ execFileSync: vi.fn<typeof answer>(answer) }));

const fs = await import('node:fs');

let count = 0;
let root: string;
let written: { stdout: MockInstance; stderr: MockInstance };

beforeEach(() => {
  count += 1;
  root = `/version-${count}`;
  written = {
    stdout: vi.spyOn(process.stdout, 'write').mockReturnValue(true),
    stderr: vi.spyOn(process.stderr, 'write').mockReturnValue(true),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** A made-up package `name` at `version`, and the folder of its command line's code. */
function packageOf(name: string, version: string): string {
  const cli = join(root, 'src', 'cli');
  fs.mkdirSync(cli, { recursive: true });
  fs.writeFileSync(join(root, 'package.json'), JSON.stringify({ name, version }));
  return cli;
}

/** A release of the made-up package `notes` at 1.2.3, as `@magicians/config/release` makes it, and its `bin` folder. */
function releaseOf(): string {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'notes', version: '1.2.3' }));
  fs.writeFileSync(join(root, 'LICENSE'), 'Apache-2.0\n');
  fs.writeFileSync(join(root, 'NOTICE'), 'Notice\n');
  return join(release({ packageDir: root, tool: 'notes' }, join(root, 'releases')), 'bin');
}

describe('versionOf', () => {
  it('gives the version and the commit of a release that config’s release made', () => {
    expect(versionOf('notes', releaseOf())).toBe('1.2.3 (abc1234)');
  });

  it('gives the version of the package named by the tool', () => {
    expect(versionOf('notes', packageOf('notes', '0.4.0'))).toBe('0.4.0');
  });

  it('gives the version of the package with the name given, where it is not the name of the tool', () => {
    const cli = packageOf('@example/notes', '0.4.0');
    expect(versionOf('notes', cli, '@example/notes')).toBe('0.4.0');
    expect(versionOf('notes', cli)).toBeUndefined();
  });

  it('gives the version of a release by the name of the tool, whatever the name of the package', () => {
    expect(versionOf('notes', releaseOf(), '@example/notes')).toBe('1.2.3 (abc1234)');
  });

  it('gives none for another package, and for a folder in neither', () => {
    expect(versionOf('notes', packageOf('other', '0.4.0'))).toBeUndefined();
    fs.mkdirSync('/alone');
    expect(versionOf('notes', '/alone')).toBeUndefined();
  });
});

describe('tellVersionOf', () => {
  it('prints the version, a line to itself', () => {
    expect(tellVersionOf('notes', releaseOf())).toBe(EXIT.done);
    expect(written.stdout).toHaveBeenCalledWith('1.2.3 (abc1234)\n');
  });

  it('prints the version of a package whose name is not the name of the tool', () => {
    const cli = packageOf('@example/notes', '0.4.0');
    expect(tellVersionOf('notes', cli, '@example/notes')).toBe(EXIT.done);
    expect(written.stdout).toHaveBeenCalledWith('0.4.0\n');
  });

  it('says on stderr when there is no version, and fails', () => {
    fs.mkdirSync(root);
    expect(tellVersionOf('notes', root)).toBe(EXIT.failed);
    expect(written.stderr).toHaveBeenCalledWith(
      'This notes is not in a release or a package, so it has no version. A release keeps notes.release.json next to its command line.\n',
    );
  });
});
