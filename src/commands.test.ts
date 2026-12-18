import { describe, expect, it } from 'vite-plus/test';
import { argsBeforeEnd, argsOf, defineCommand, isRequired, resolve, written } from './commands.ts';

describe('the parts of a command', () => {
  it('have no arguments when the command defines none', async () => {
    expect(await argsOf(defineCommand({ run() {} }))).toEqual({});
  });

  it('come as they are, from a promise, or from a function', async () => {
    expect(await resolve('now')).toBe('now');
    expect(await resolve(Promise.resolve('promised'))).toBe('promised');
    expect(await resolve(() => 'lazy')).toBe('lazy');
  });

  it('need an argument unless it is optional or has a default, and an option that says so', () => {
    expect(isRequired({ type: 'positional' })).toBe(true);
    expect(isRequired({ type: 'positional', required: false })).toBe(false);
    expect(isRequired({ type: 'positional', default: 'x' })).toBe(false);
    expect(isRequired({ type: 'string', required: true })).toBe(true);
    expect(isRequired({ type: 'string' })).toBeFalsy();
  });

  it('write an argument in capitals, and an option as its flags', () => {
    expect(written('note', { type: 'positional' })).toBe('NOTE');
    expect(written('output', { type: 'string', alias: ['o'] })).toBe('-o, --output');
    expect(written('json', { type: 'boolean' })).toBe('--json');
  });
});

describe('the words before --', () => {
  it('are all of them when there is no --', () => {
    expect(argsBeforeEnd(['a', '--json'])).toEqual(['a', '--json']);
    expect(argsBeforeEnd(['a', '--', '--json'])).toEqual(['a']);
  });
});
