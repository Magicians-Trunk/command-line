import { describe, expect, it } from 'vite-plus/test';
import { EXIT } from '../exit-codes/exit-codes.ts';
import { optionNames, unknownOption } from './options.ts';

describe('the names of a command’s options', () => {
  it('take a long alias as a long option, and a letter as a short one', () => {
    const { long, short } = optionNames({
      verbose: { type: 'boolean', alias: ['v', 'loud'] },
    });
    expect([...long]).toEqual(expect.arrayContaining(['verbose', 'no-verbose', 'loud']));
    expect([...short]).toEqual(['h', 'v']);
  });

  it('are each option in kebab and camel case, and no argument', () => {
    const { long, short } = optionNames({
      note: { type: 'positional' },
      'due-date': { type: 'string' },
    });
    expect([...long]).toEqual(['help', 'due-date', 'dueDate']);
    expect([...short]).toEqual(['h']);
  });

  it('are an option in camel case in kebab case too, as the parser reads both', () => {
    const { long } = optionNames({ includeArchived: { type: 'boolean' } });
    expect([...long]).toEqual(
      expect.arrayContaining(['include-archived', 'no-include-archived', 'includeArchived']),
    );
  });
});

describe('an option that the command does not take', () => {
  const args = {
    note: { type: 'positional' },
    title: { type: 'string', alias: 't' },
    tag: { type: 'string', alias: 'g' },
  } as const;
  const told = (...rawArgs: string[]) => unknownOption('notes add', rawArgs, args);

  it('is a usage error with the nearest option, also when it has a value', () => {
    expect(told('Plans', '--titel=T')?.message).toBe(
      'notes add has no option --titel. The nearest option is --title.',
    );
    expect(told('--titel')).toMatchObject({ exit: EXIT.usage, about: [] });
  });

  it('is told with what the tool says to use in its place', () => {
    const instead = { 'notes add --name': 'Give the name after add.' };
    expect(unknownOption('notes add', ['--name=x'], args, instead)?.message).toBe(
      'notes add has no option --name. Give the name after add.',
    );
  });

  it('names the option alone, when no option is near and it is a plain option name', () => {
    expect(told('-z')?.message).toBe('notes add has no option -z.');
    expect(told('--json')?.message).toBe('notes add has no option --json.');
    expect(told('--version=2')?.message).toBe('notes add has no option --version.');
  });

  it('says how to give a value that starts with -, for a word that is not an option name', () => {
    expect(told('-zebra')?.message).toBe(
      'notes add has no option -zebra. If -zebra is the value of an option, write it after an equals sign, such as --option=-zebra.',
    );
    expect(told('-tz')?.message).toContain('has no option -tz. If -tz is the value');
    expect(told('--5')?.message).toBe(
      'notes add has no option --5. If --5 is the value of an option, write it after an equals sign, such as --option=--5.',
    );
  });

  it('is not one the command takes, a plain argument, a negative number, or after --', () => {
    expect(told('Plans', '--title', 'T', '-t', 'T', '-tg', '--help', '-h', '-1')).toBeUndefined();
    expect(told('Plans', '--', '--titel')).toBeUndefined();
  });
});
