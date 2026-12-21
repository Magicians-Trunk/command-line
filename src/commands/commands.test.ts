import { describe, expect, expectTypeOf, it } from 'vite-plus/test';
import { argsBeforeEnd, defineCommand, resolve, written } from './commands.ts';
import type {
  Command,
  CommandGroup,
  Commands,
  RunnableCommand,
  ToolCommand,
  ToolMeta,
} from './commands.ts';
import type { InputCommand } from '../input/input.ts';

describe('the parts of a command', () => {
  it('come as they are, from a promise, or from a function', async () => {
    expect(await resolve('now')).toBe('now');
    expect(await resolve(Promise.resolve('promised'))).toBe('promised');
    expect(await resolve(() => 'lazy')).toBe('lazy');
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

/** A command that runs, and has commands under it. */
interface RunsAndGroups {
  run: () => void;
  subCommands: Commands;
}

describe('the type of a command', () => {
  it('takes a run, or commands under it', () => {
    expectTypeOf<Pick<RunsAndGroups, 'run'>>().toExtend<Command>();
    expectTypeOf<Pick<RunsAndGroups, 'run'>>().toExtend<ToolCommand>();
    expectTypeOf<Pick<RunsAndGroups, 'subCommands'>>().toExtend<Command>();
    expectTypeOf<Pick<RunsAndGroups, 'subCommands'>>().toExtend<ToolCommand>();
  });

  it('stays the kind that defineCommand got: a command that runs, or a command group', () => {
    expectTypeOf(defineCommand({ run() {} })).toExtend<RunnableCommand>();
    expectTypeOf(defineCommand({ run() {} })).not.toExtend<CommandGroup>();
    expectTypeOf(defineCommand({ subCommands: {} })).toExtend<CommandGroup>();
    expectTypeOf(defineCommand({ subCommands: {} })).not.toExtend<RunnableCommand>();
  });

  it('refuses a run beside commands under it', () => {
    expectTypeOf<RunsAndGroups>().not.toExtend<Command>();
    expectTypeOf<RunsAndGroups>().not.toExtend<ToolCommand>();
    expectTypeOf<RunsAndGroups & Pick<InputCommand, 'input'>>().not.toExtend<InputCommand>();
    // @ts-expect-error A command with commands under it has no run.
    defineCommand({ run() {}, subCommands: {} });
  });

  it("leaves out citty's alias and default, which a command line does not read", () => {
    expectTypeOf<ToolMeta>().not.toHaveProperty('alias');
    expectTypeOf<Command>().not.toHaveProperty('default');
    expectTypeOf<ToolCommand>().not.toHaveProperty('default');
    // @ts-expect-error A command has no alias.
    defineCommand({ meta: { alias: 'r' }, run() {} });
    // @ts-expect-error A command group has no default command.
    defineCommand({ default: 'read', subCommands: {} });
  });
});
