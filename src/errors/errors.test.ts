import { describe, expect, it } from 'vite-plus/test';
import { exitOf } from './errors.ts';
import { EXIT } from '../exit-codes/exit-codes.ts';

/** What the system cannot read or write, as Node throws it, with its code. */
const refused = (code: string, syscall = 'open') =>
  Object.assign(new Error(`${code}: as Node says it`), { code, syscall });

describe('the exit code of an error', () => {
  it('gives each refusal of the disk its exit code, and any other refusal 1', () => {
    expect(exitOf(refused('ENOENT'))).toBe(EXIT.notFound);
    expect(exitOf(refused('EEXIST'))).toBe(EXIT.alreadyThere);
    expect(exitOf(refused('EACCES'))).toBe(EXIT.denied);
    expect(exitOf(refused('EPERM'))).toBe(EXIT.denied);
    expect(exitOf(refused('EXDEV'))).toBe(EXIT.failed);
    expect(exitOf(new Error('No.'))).toBe(EXIT.failed);
  });

  it('is 1 for a program that is not there, and 4 for one that the system does not let run', () => {
    expect(exitOf(refused('ENOENT', 'spawn pandoc'))).toBe(EXIT.failed);
    expect(exitOf(refused('ENOENT', 'spawnSync /opt/bin/pandoc'))).toBe(EXIT.failed);
    expect(exitOf(refused('EACCES', 'spawn pandoc'))).toBe(EXIT.denied);
  });
});
