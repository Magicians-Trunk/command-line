import { describe, expectTypeOf, it } from 'vite-plus/test';
import type { Commands } from '../commands/commands.ts';
import type { HelpGroup, Tool, ToolAbout } from './tool.ts';

/** A command of a tool's own that runs. */
interface Runs {
  run: () => void;
}

/** A command of a tool's own that only sets the tool up. */
interface SetsUp {
  setup: () => void;
}

/** A command of a tool's own with commands under it. */
interface Groups {
  subCommands: Commands;
}

describe('the type of a tool', () => {
  it('takes a command that runs, or help groups with a command that sets the tool up', () => {
    expectTypeOf<ToolAbout & { groups: []; command: Runs }>().toExtend<Tool>();
    expectTypeOf<ToolAbout & { groups: HelpGroup[]; command: SetsUp }>().toExtend<Tool>();
    expectTypeOf<ToolAbout & { groups: HelpGroup[] }>().toExtend<Tool>();
  });

  it('refuses a command that runs beside help groups', () => {
    expectTypeOf<ToolAbout & { groups: HelpGroup[]; command: Runs }>().not.toExtend<Tool>();
  });

  it('refuses commands under its own command, with no help groups and beside them', () => {
    expectTypeOf<ToolAbout & { groups: []; command: Groups }>().not.toExtend<Tool>();
    expectTypeOf<ToolAbout & { groups: HelpGroup[]; command: Groups }>().not.toExtend<Tool>();
  });
});
