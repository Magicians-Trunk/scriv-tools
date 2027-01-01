/** The section types, and the section type of each binder level: the Section Types pane. */
import { defineCommand } from '@magicians/command-line/commands';
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { z } from 'zod';
import {
  addLevel,
  addSectionType,
  changeSectionType,
  removeLevel,
  removeSectionType,
  setLevelType,
} from '../binder/list-names.ts';
import type { LevelKind } from '../binder/list-names.ts';
import { entryChangeSchema } from '../binder/list-entries.ts';
import { argument, asksFirst, asksFirstInput, count, project, wholeNumber } from './args.ts';
import { saving, savingInput } from './saving.ts';
import { changing, deleting, IF_THERE, placeOption, saves } from './list-options.ts';
import { defineInputCommand } from './input-command.ts';

const typeName = argument('The name of the section type.');

/** The kinds of item that the binder levels give a section type, as the command line names them. */
const LEVEL_KIND_NAMES = ['folders', 'groups', 'files'] as const;

/** The kind of item that each name of {@link LEVEL_KIND_NAMES} names, as the library takes it. */
const LEVEL_KINDS: Record<(typeof LEVEL_KIND_NAMES)[number], LevelKind> = {
  folders: 'folders',
  groups: 'containers',
  files: 'files',
};

/** The arguments of `section-type add`. */
const sectionTypeAddArgs = {
  project,
  name: typeName,
  index: placeOption('it goes last'),
  ...saving,
} satisfies ArgsDef;

/** The whole input of `section-type add`. */
const sectionTypeAddInput = z.object({
  project: z.string(),
  name: z.string(),
  index: z.string().optional(),
  ...savingInput,
});

/** Runs `section-type add` on its input. */
async function runSectionTypeAdd(
  _context: CommandContext<typeof sectionTypeAddArgs>,
  args: z.infer<typeof sectionTypeAddInput>,
) {
  const at = count('index', args.index);
  await changing(args, (held) => addSectionType(held, args.name, at));
}

/** The arguments of `section-type set`. */
const sectionTypeSetArgs = {
  project,
  type: typeName,
  name: { type: 'string', description: 'The new name of the section type.' },
  index: placeOption('it stays where it is'),
  ...saving,
} satisfies ArgsDef;

/** The whole input of `section-type set`, with the new name as the library takes it. */
const sectionTypeSetInput = z.object({
  project: z.string(),
  type: z.string(),
  name: entryChangeSchema.shape.name,
  index: z.string().optional(),
  ...savingInput,
});

/** Runs `section-type set` on its input. */
async function runSectionTypeSet(
  _context: CommandContext<typeof sectionTypeSetArgs>,
  args: z.infer<typeof sectionTypeSetInput>,
) {
  const change = { name: args.name, at: count('index', args.index) };
  await changing(args, (held) => changeSectionType(held, args.type, change));
}

/** The whole input of `section-type remove`. */
const sectionTypeRemoveInput = z.object({
  project: z.string(),
  type: z.string(),
  ...asksFirstInput,
  ...savingInput,
});

/** The arguments of `section-type level`. */
const sectionTypeLevelArgs = {
  project,
  kind: argument('folders, groups or files. A group is a text item with items under it.'),
  level: argument('The binder level, from 0.'),
  type: {
    type: 'positional',
    description: 'The name of the section type.',
    required: false,
  },
  add: { type: 'boolean', description: 'Add a level below this level.' },
  remove: { type: 'boolean', description: 'Remove this level.' },
  ...saving,
} satisfies ArgsDef;

/** The input of `section-type level`, each value as the command line gives it. */
const sectionTypeLevelValues = z.object({
  project: z.string(),
  kind: z.enum(LEVEL_KIND_NAMES),
  level: z.string(),
  type: z.string().optional(),
  add: z.boolean().optional(),
  remove: z.boolean().optional(),
  ...savingInput,
});

/** The input of `section-type level`. See `sectionTypeLevelInput`. */
type SectionTypeLevelInput = z.infer<typeof sectionTypeLevelValues>;

/** Refuses what `--remove` would drop: `--add`, and a section type. */
function removeTakesNoMore(
  input: SectionTypeLevelInput,
  context: z.core.$RefinementCtx<SectionTypeLevelInput>,
): void {
  if (input.remove !== true) {
    return;
  }
  if (input.add === true) {
    context.addIssue({
      code: 'custom',
      path: ['remove'],
      message: 'give --add or --remove, not both',
    });
  }
  if (input.type !== undefined) {
    context.addIssue({ code: 'custom', path: ['type'], message: 'it does not go with --remove' });
  }
}

/** The whole input of `section-type level`. `--remove` takes no `--add` and no section type. */
const sectionTypeLevelInput = sectionTypeLevelValues.superRefine(removeTakesNoMore);

/** Runs `section-type level` on its input. */
async function runSectionTypeLevel(
  _context: CommandContext<typeof sectionTypeLevelArgs>,
  args: SectionTypeLevelInput,
) {
  const kind = LEVEL_KINDS[args.kind];
  const level = wholeNumber(args.level);
  if (level === undefined) {
    throw new UsageError('LEVEL takes a whole number, from 0.', ['level']);
  }
  const { type } = args;
  if (type === undefined && args.add !== true && args.remove !== true) {
    throw new UsageError('Give a section type, --add or --remove.', ['type', 'add', 'remove']);
  }
  await changing(args, (held) => {
    if (args.remove) {
      removeLevel(held, kind, level);
    } else if (args.add) {
      addLevel(held, kind, level, type);
    } else {
      setLevelType(held, kind, level, type!);
    }
  });
}

/** The `section-type` commands. */
export const sectionTypeCommand = defineCommand({
  meta: {
    description: 'Change the section types, and the section type of each binder level.',
  },
  subCommands: {
    add: defineInputCommand({
      name: 'scriv-tools section-type add',
      meta: { description: saves(`Add a section type. ${IF_THERE('section type')}`) },
      args: sectionTypeAddArgs,
      input: sectionTypeAddInput,
      run: runSectionTypeAdd,
    }),
    set: defineInputCommand({
      name: 'scriv-tools section-type set',
      meta: {
        description: saves('Change the name of a section type, or its place in the list.'),
      },
      args: sectionTypeSetArgs,
      input: sectionTypeSetInput,
      run: runSectionTypeSet,
    }),
    remove: defineInputCommand({
      name: 'scriv-tools section-type remove',
      meta: {
        description: saves(
          'Remove a section type, also from the binder levels and from the layouts for it. The items that had this section type get their section type from the binder structure again.',
        ),
      },
      args: { project, type: typeName, ...asksFirst, ...saving },
      input: sectionTypeRemoveInput,
      run: (_context, args) =>
        deleting(args, (held) => {
          removeSectionType(held, args.type);
          return `the section type "${args.type}", also from the items, binder levels and layouts that have it`;
        }),
    }),
    level: defineInputCommand({
      name: 'scriv-tools section-type level',
      meta: {
        description: saves(
          'Set the section type of a binder level, for binder folders, file groups or files. ' +
            'Level 0 is the first row, and the last row applies to all deeper levels. ' +
            '--add adds a level below this level. ' +
            'If you do not give a section type, the new level gets the section type of this level. ' +
            '--remove removes this level, and the levels below it move up. It takes no section type.',
        ),
      },
      args: sectionTypeLevelArgs,
      input: sectionTypeLevelInput,
      run: runSectionTypeLevel,
    }),
  },
});
