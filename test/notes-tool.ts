import { defineCommand } from '../src/commands/commands.ts';
import type { ArgsDef, CommandContext } from 'citty';
import { z } from 'zod';
import { EXIT } from '../src/exit-codes/exit-codes.ts';
import { checkInput } from '../src/input/input.ts';
import type { InputCommand } from '../src/input/input.ts';
import { printJson } from '../src/json/json.ts';
import { goAhead, noInput, yes } from '../src/questions/questions.ts';
import type { GroupedTool, OneCommandTool, ToolError } from '../src/tool/tool.ts';

/** An error of the tool's own, about the note that a command line names. */
export class NoNoteError extends Error {}

/** An error of the tool's own that is about no argument. */
export class LockedError extends Error {}

/** What the next `notes read` does. */
export const reading = { notes: (note: string) => `Note ${note}` };

/** Names that every JavaScript object inherits, so a lookup by name finds them unless it reads only its own. */
export const inheritedNames = ['toString', 'constructor', '__proto__', 'hasOwnProperty'] as const;

/** The names that every object inherits, but `__proto__`, whose value citty's parser drops. */
export const inheritedOptionNames = inheritedNames.filter((name) => name !== '__proto__');

const note = { type: 'positional', description: 'The name of the note.', required: true } as const;

/** The made-up tool's own errors. */
export const noteErrors: readonly ToolError[] = [
  { type: NoNoteError, exit: EXIT.notFound, about: ['note'] },
  { type: LockedError, exit: EXIT.conflict },
];

/** The arguments and options of `notes read`. */
const readArgs = {
  note,
  json: { type: 'boolean', description: 'Print JSON.' },
  width: {
    type: 'string',
    alias: 'w',
    valueHint: 'columns',
    description: 'The width.',
  },
} satisfies ArgsDef;

/** `notes read`: prints the note, or with `--json`, prints it as JSON. */
function printNote({ args }: CommandContext<typeof readArgs>): void {
  const text = reading.notes(args.note);
  if (args.json) {
    printJson({ text });
  } else {
    process.stdout.write(`${text}\n`);
  }
}

/** A made-up tool, with a command of each shape. */
export const notes: GroupedTool = {
  name: 'notes',
  description: 'Read and change notes.',
  groups: [
    {
      title: 'Read',
      commands: {
        read: defineCommand({
          meta: { description: 'Print a note. The command prints the text of the note.' },
          args: readArgs,
          run: printNote,
        }),
      },
    },
    {
      title: 'Change',
      commands: {
        // Lazily, as citty allows.
        tag: async () =>
          defineCommand({
            meta: { description: 'Change the tags of a note.' },
            subCommands: () => ({
              set: defineCommand({
                meta: { description: 'Set a tag.' },
                args: {
                  note,
                  folder: { type: 'positional', description: 'The folder.', required: false },
                  to: { type: 'string', required: true, description: 'The tag.' },
                },
                run() {},
              }),
            }),
          }),
      },
    },
  ],
  examples: {
    notes: [['Print the note Plans.', 'notes read Plans']],
    'notes read': [['Print the note Plans as JSON.', 'notes read Plans --json']],
  },
  errors: noteErrors,
  bugs: 'https://example.test/issues',
  tellVersion: () => void process.stdout.write('1.2.3\n'),
};

/** What the setup and the cleanup of a tool's own command saw, in order. */
export const steps: string[] = [];

/** The arguments and options of `add-note`. */
const addNoteArgs = {
  note,
  input: { type: 'boolean', description: 'Read the text from stdin.', default: true },
  kind: { type: 'enum', options: ['plain', 'list', 'table'], description: 'The kind of note.' },
  tone: { type: 'enum', description: 'Any tone.' },
  ...noInput,
  ...yes,
} satisfies ArgsDef;

/** `add-note`: adds the note, and asks first to replace the note Old. The note Plans is locked. */
async function addTheNote({ args, rawArgs }: CommandContext<typeof addNoteArgs>): Promise<void> {
  if (args.note === 'Plans') {
    throw new LockedError('Plans is there already.');
  }
  if (args.note === 'Old') {
    await goAhead('Replace the note Old?', { args, rawArgs });
  }
  steps.push(`add ${args.note} input ${String(args.input)} no-input ${String(args['no-input'])}`);
}

/** A made-up tool that is one command, with a setup and a cleanup of its own. */
export const addNote: OneCommandTool = {
  name: 'add-note',
  description: 'Add a note. The note goes into the notes folder.',
  groups: [],
  command: defineCommand({
    args: addNoteArgs,
    setup: () => void steps.push('setup'),
    cleanup: () => void steps.push('cleanup'),
    run: addTheNote,
  }),
  examples: { 'add-note': [['Add the note Trips.', 'add-note Trips']] },
  errors: [{ type: LockedError, exit: EXIT.conflict, about: ['note'] }],
};

/** What the hidden command of `vault` ran. */
export const sealed: string[] = [];

/** A made-up tool with hidden commands, which only `--all` lists. */
export const vault: GroupedTool = {
  name: 'vault',
  description: 'Keep secrets.',
  groups: [
    {
      title: 'Secrets',
      commands: {
        secret: defineCommand({
          meta: { description: 'Read and write secrets.' },
          subCommands: {
            read: defineCommand({ meta: { description: 'Read a secret.' }, run() {} }),
            quiet: defineCommand({ meta: { hidden: true }, run() {} }),
          },
        }),
      },
    },
    {
      title: 'Passed through',
      commands: {
        api: defineCommand({
          meta: { description: 'The API of the vault, passed through.', hidden: true },
          subCommands: { seal: defineCommand({ run: () => void sealed.push('seal') }) },
        }),
      },
    },
  ],
  examples: {},
  errors: [],
};

/** The schema of `pin-note`'s whole input. */
const pinInput = z
  .object({
    title: z.string(),
    count: z.number().int().min(1),
    colour: z.enum(['red', 'blue']).default('red'),
    place: z.object({ shelf: z.string() }).optional(),
  })
  .refine(({ title }) => title !== 'none', 'A note needs a title');

/** What `pin-note` pinned. */
export const pins: unknown[] = [];

const pinArgs = {
  title: { type: 'string', description: 'The title of the note.' },
  count: { type: 'string', description: 'How many to pin.' },
  colour: { type: 'string', description: 'The colour of the pin.' },
  place: { type: 'string', description: 'Where it goes, as JSON.' },
  quiet: { type: 'boolean', description: 'Print nothing.' },
} as const;

/** `pin-note`: checks its whole input against its schema, and pins the note as the schema parses it. */
function pinTheNote({ args }: CommandContext<typeof pinArgs>): void {
  const input = {
    title: args.title,
    count: /^\d+$/.test(args.count ?? '') ? Number(args.count) : args.count,
    colour: args.colour,
    place: args.place === undefined ? undefined : JSON.parse(args.place),
  };
  pins.push(checkInput('pin-note', pinInput, input, pinArgs));
}

const pinCommand: InputCommand<typeof pinArgs> = {
  ...defineCommand({
    args: pinArgs,
    run: pinTheNote,
  }),
  input: pinInput,
};

/** A made-up tool that is one command with the schema of its input, which alone decides what it requires. */
export const pinNote: OneCommandTool = {
  name: 'pin-note',
  description: 'Pin a note.',
  groups: [],
  command: pinCommand,
  examples: {},
  errors: [],
};
