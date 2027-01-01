/** The label list and the status list: the Label List and Status List panes. */
import { defineCommand } from '@magicians/command-line/commands';
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { z } from 'zod';
import {
  addListEntry,
  changeListEntry,
  removeListEntry,
  setLabelColor,
  setListTitle,
} from '../binder/list-names.ts';
import type { EntryList } from '../binder/list-names.ts';
import { entryChangeSchema } from '../binder/list-entries.ts';
import { argument, asksFirst, asksFirstInput, count, project } from './args.ts';
import { saving, savingInput } from './saving.ts';
import {
  changing,
  COLOR,
  colorParts,
  deleting,
  IF_THERE,
  placeOption,
  saves,
} from './list-options.ts';
import { defineInputCommand } from './input-command.ts';

/** The whole input of `label add` and `status add`. */
const entryAddInput = z.object({
  project: z.string(),
  name: z.string(),
  index: z.string().optional(),
  ...savingInput,
});

/** The whole input of `label set` and `status set`, with the new name as the library takes it. */
const entrySetInput = z.object({
  project: z.string(),
  entry: z.string(),
  name: entryChangeSchema.shape.name,
  index: z.string().optional(),
  default: z.boolean().optional(),
  ...savingInput,
});

/** The whole input of `label remove` and `status remove`. */
const entryRemoveInput = z.object({
  project: z.string(),
  entry: z.string(),
  ...asksFirstInput,
  ...savingInput,
});

/** The whole input of `label title` and `status title`. */
const entryTitleInput = z.object({ project: z.string(), title: z.string(), ...savingInput });

/** The options that change an entry of a label or status list. */
const entryChangeArgs = (list: EntryList) =>
  ({
    name: { type: 'string', description: `The new name of the ${list}.` },
    index: placeOption('it stays where it is'),
    default: { type: 'boolean', description: `Make it the ${list} that new items get.` },
  }) as const;

/** What the options in {@link entryChangeArgs} change of an entry, as the library takes it. */
const entryChange = (args: z.infer<typeof entrySetInput>) => ({
  name: args.name,
  at: count('index', args.index),
  isDefault: args.default,
});

/** The commands of a label or status list: both panes work one way. */
function entryCommands(list: EntryList) {
  const entry = argument(`The name of the ${list}.`);
  return {
    add: defineInputCommand({
      name: `scriv-tools ${list} add`,
      meta: { description: saves(`Add a ${list}. ${IF_THERE(list)}`) },
      args: { project, name: entry, index: placeOption('it goes last'), ...saving },
      input: entryAddInput,
      async run(_context, args) {
        const at = count('index', args.index);
        await changing(args, (held) => addListEntry(held, list, args.name, at));
      },
    }),
    set: defineInputCommand({
      name: `scriv-tools ${list} set`,
      meta: {
        description: saves(
          `Change the name of a ${list} or its place in the list, or make it the ${list} that new items get. ` +
            `You can also change the entry for no ${list}, and make it the default again.`,
        ),
      },
      args: {
        project,
        entry,
        ...entryChangeArgs(list),
        ...saving,
      },
      input: entrySetInput,
      async run(_context, args) {
        const change = entryChange(args);
        await changing(args, (held) => changeListEntry(held, list, args.entry, change));
      },
    }),
    remove: defineInputCommand({
      name: `scriv-tools ${list} remove`,
      meta: {
        description: saves(`Remove a ${list}. The items that had it then have no ${list}.`),
      },
      args: { project, entry, ...asksFirst, ...saving },
      input: entryRemoveInput,
      run: (_context, args) =>
        deleting(args, (held) => {
          removeListEntry(held, list, args.entry);
          return `the ${list} "${args.entry}", also from the items that have it`;
        }),
    }),
    title: defineInputCommand({
      name: `scriv-tools ${list} title`,
      meta: { description: saves(`Change the title of the ${list} list.`) },
      args: { project, title: argument('The new title of the list.'), ...saving },
      input: entryTitleInput,
      run: (_context, args) => changing(args, (held) => setListTitle(held, list, args.title)),
    }),
  };
}

/** The commands of the label list. */
const labels = entryCommands('label');

/** The arguments of `label set`: those of a status, and the colour, which only a label has. */
const labelSetArgs = {
  project,
  entry: argument('The name of the label.'),
  ...entryChangeArgs('label'),
  color: { type: 'string', description: `The colour: ${COLOR}. The entry for no label has none.` },
  ...saving,
} satisfies ArgsDef;

/** The whole input of `label set`. */
const labelSetInput = entrySetInput.extend({ color: z.string().optional() });

/** Runs `label set` on its input. */
async function runLabelSet(
  _context: CommandContext<typeof labelSetArgs>,
  args: z.infer<typeof labelSetInput>,
) {
  const color = args.color === undefined ? undefined : colorParts(args.color);
  if (args.color !== undefined && !color) {
    throw new UsageError(`--color takes ${COLOR}.`, ['color']);
  }
  await changing(args, (held) => {
    if (color) {
      setLabelColor(held, args.entry, color);
    }
    changeListEntry(held, 'label', args.entry, entryChange(args));
  });
}

const labelSet = defineInputCommand({
  name: 'scriv-tools label set',
  meta: {
    description: saves(
      'Change the name or the colour of a label, or its place in the list, or make it the label that new items get. ' +
        'You can also change the entry for no label, and make it the default again.',
    ),
  },
  args: labelSetArgs,
  input: labelSetInput,
  run: runLabelSet,
});

/** The `label` commands. */
export const labelCommand = defineCommand({
  meta: { description: 'Change the label list of the project.' },
  subCommands: { ...labels, set: labelSet },
});

/** The `status` commands. */
export const statusCommand = defineCommand({
  meta: { description: 'Change the status list of the project.' },
  subCommands: entryCommands('status'),
});
