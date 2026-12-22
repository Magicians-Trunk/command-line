/**
 * A tool's `link` command on the real disk of this computer, in a temporary folder of its own, for
 * the made-up tool `notes`. The tests run it on a disk in memory, so only this check shows that the
 * system makes the link, that the link leads to the release's command line, and that a second link
 * finds the first as its own.
 *
 * It must show: the bin folder holds a link named notes, the system resolves it to the release's
 * file, and a link again changes nothing.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { linkInput, runLink } from '../src/link/link.ts';

/** The temporary folders the checks made, for each to remove after it. */
const made: string[] = [];

/** The file that the check's process runs from, before the check gives the tool's own. */
const ran = process.argv[1];

afterEach(() => {
  process.argv[1] = ran!;
  vi.restoreAllMocks();
  for (const dir of made.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('a tool’s link on the real disk', () => {
  it('links the release into the bin folder, where the system finds it, and finds it again', async () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'notes-link-')));
    made.push(root);
    const bin = path.join(root, 'bin');
    const target = path.join(root, 'release', 'notes.mjs');
    fs.mkdirSync(path.dirname(target));
    fs.writeFileSync(target, '#!/usr/bin/env node\n');
    process.argv[1] = target;
    const said = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const link = () => runLink('notes', linkInput.parse({ dir: bin, yes: true }));
    await link();
    const linked = path.join(bin, 'notes');
    expect(fs.lstatSync(linked).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(linked)).toBe(target);
    await link();
    expect(said).toHaveBeenLastCalledWith(`Already linked: ${linked} -> ${target}\n`);
    expect(fs.readdirSync(bin)).toEqual(['notes']);
  });
});
