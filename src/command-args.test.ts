import { describe, expect, it } from 'vite-plus/test';
import { argsOf, isRequired } from './command-args.ts';
import { defineCommand } from './commands.ts';

describe('the arguments and options of a command', () => {
  it('are none when the command defines none', async () => {
    expect(await argsOf(defineCommand({ run() {} }))).toEqual({});
  });

  it('need an argument unless it is optional or has a default, and an option that says so', () => {
    expect(isRequired({ type: 'positional' })).toBe(true);
    expect(isRequired({ type: 'positional', required: false })).toBe(false);
    expect(isRequired({ type: 'positional', default: 'x' })).toBe(false);
    expect(isRequired({ type: 'string', required: true })).toBe(true);
    expect(isRequired({ type: 'string' })).toBeFalsy();
  });
});
