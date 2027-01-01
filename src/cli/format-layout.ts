/** The command that changes a section layout of a compile format. */
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { printJson } from '@magicians/command-line/json';
import { z } from 'zod';
import { changeLayout, layoutChangeSchema, showLayout } from '../compile/layout-changes.ts';
import type { LayoutChange } from '../compile/layout-changes.ts';
import { LETTER_CASES } from '../compile/scrformat-layouts.ts';
import { projectAt } from './opened.ts';
import {
  asksFirst,
  asksFirstInput,
  deleteAheadOfSave,
  project,
  format,
  yesNo,
  wholeNumber,
  YES_NO,
} from './args.ts';
import { saving, savingInput, save } from './saving.ts';
import { defineInputCommand } from './input-command.ts';
import { saves, spaceFlags, spaces, yesNoFlag } from './format-options.ts';

/**
 * What --hashes says to write for a title's "Number of hashes", or `level` to leave it By Level.
 */
const BY_LEVEL = 'level';

/** The number of hashes --hashes gives, when the command line has it: a whole number from 0, or null By Level. */
function hashes(value: string | undefined): number | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (value === BY_LEVEL) {
    return null;
  }
  const hashCount = wholeNumber(value);
  if (hashCount === undefined) {
    throw new UsageError(`--hashes takes a whole number from 0, or ${BY_LEVEL}.`, ['hashes']);
  }
  return hashCount;
}

/** An option that gives a part of the layout a paragraph style of the format. */
const partStyle = (part: string, more = '') =>
  ({
    type: 'string',
    valueHint: 'style',
    description: `The paragraph style of ${part}, by its name in the format. ${more}"" takes the style off.`,
  }) as const;

const layoutFlag = (what: string) => yesNoFlag(`Include ${what} in the layout`);

/** The letter cases that a format writes, as the help lists them. */
const CASES = `${LETTER_CASES.slice(0, -1).join(', ')} or ${LETTER_CASES.at(-1)}`;

/** What --add tells: the new layout is not a copy of one, and how to start from a copy. */
const FROM_SCRATCH =
  'The new layout has the plain formatting samples, and does not override the text formatting. To start from a copy of a different layout, use: scriv-tools format layout <PROJECT> <layout> --copy <new name>';

/** The arguments of `format layout`. */
const formatLayoutArgs = {
  project,
  layout: {
    type: 'positional',
    description: 'The name of the section layout.',
    required: true,
  },
  format,
  add: {
    type: 'boolean',
    description: 'Add a layout with this name, which includes the title and the text.',
  },
  copy: {
    type: 'string',
    valueHint: 'name',
    description: 'Copy the layout to a new layout with this name, and change the copy.',
  },
  remove: { type: 'boolean', description: 'Remove the layout.' },
  name: { type: 'string', description: 'The new name of the layout.' },
  title: layoutFlag('the title of the item'),
  metadata: layoutFlag('the metadata of the item'),
  synopsis: layoutFlag('the synopsis of the item'),
  text: layoutFlag('the text of the item'),
  notes: layoutFlag('the notes of the item'),
  'title-prefix': { type: 'string', description: 'The text before each title.' },
  'title-suffix': { type: 'string', description: 'The text after each title.' },
  'title-case': { type: 'string', description: `The case of the title: ${CASES}.` },
  'prefix-case': {
    type: 'string',
    description: `The case of the title prefix: ${CASES}.`,
  },
  'suffix-case': {
    type: 'string',
    description: `The case of the title suffix: ${CASES}.`,
  },
  'title-style': partStyle('the title'),
  'prefix-style': partStyle('the title prefix'),
  'suffix-style': partStyle('the title suffix'),
  'text-style': partStyle(
    'the text',
    'The compile uses it with Override text and notes formatting on. ',
  ),
  'run-in': yesNoFlag('Run the title into the text after it'),
  hashes: {
    type: 'string',
    description: `The number of hashes at the start of a title. 0 is no hashes. ${BY_LEVEL} gives one hash for each level of the item.`,
  },
  'prefix-inside-hashes': yesNoFlag('Put the prefix of a title inside its hashes'),
  'suffix-inside-hashes': yesNoFlag('Put the suffix of a title inside its hashes'),
  'override-formatting': yesNoFlag(
    'Give the text formatting of the layout to text with no style (Override text and notes formatting)',
  ),
  ...spaceFlags('in the text formatting of the layout'),
  ...asksFirst,
  ...saving,
} satisfies ArgsDef;

/** What `format layout` changes of a layout, as the library takes it. */
const layoutChange = layoutChangeSchema.shape;
/** The styles that it gives the parts, each by its name. */
const partNames = layoutChange.styles.unwrap().shape;

/** The whole input of `format layout`, with what it changes of the layout as the library takes it. */
const formatLayoutInput = z.object({
  project: z.string(),
  layout: z.string(),
  format: z.string().optional(),
  add: layoutChange.add,
  copy: layoutChange.copy,
  remove: layoutChange.remove,
  name: layoutChange.name,
  title: z.enum(YES_NO).optional(),
  metadata: z.enum(YES_NO).optional(),
  synopsis: z.enum(YES_NO).optional(),
  text: z.enum(YES_NO).optional(),
  notes: z.enum(YES_NO).optional(),
  'title-prefix': layoutChange.titlePrefix,
  'title-suffix': layoutChange.titleSuffix,
  'title-case': layoutChange.titleCase,
  'prefix-case': layoutChange.prefixCase,
  'suffix-case': layoutChange.suffixCase,
  'title-style': partNames.title,
  'prefix-style': partNames.titlePrefix,
  'suffix-style': partNames.titleSuffix,
  'text-style': partNames.text,
  'run-in': z.enum(YES_NO).optional(),
  hashes: z.string().optional(),
  'prefix-inside-hashes': z.enum(YES_NO).optional(),
  'suffix-inside-hashes': z.enum(YES_NO).optional(),
  'override-formatting': z.enum(YES_NO).optional(),
  'space-before': z.string().optional(),
  'space-after': z.string().optional(),
  ...asksFirstInput,
  ...savingInput,
});

/** The styles that the command line gives the parts of a layout, where it gives any. */
function partStyles(input: z.infer<typeof formatLayoutInput>): LayoutChange['styles'] {
  const styles = {
    title: input['title-style'],
    titlePrefix: input['prefix-style'],
    titleSuffix: input['suffix-style'],
    text: input['text-style'],
  };
  return Object.values(styles).some((style) => style !== undefined) ? styles : undefined;
}

/** Runs `format layout`. Its input fits its schema, so each case names a letter case. */
async function runFormatLayout(
  _context: CommandContext<typeof formatLayoutArgs>,
  input: z.infer<typeof formatLayoutInput>,
) {
  const held = await projectAt(input.project);
  const { spaceBefore, spaceAfter } = spaces(input);
  const change = {
    remove: input.remove,
    add: input.add,
    copy: input.copy,
    name: input.name,
    titles: yesNo(input.title),
    metadata: yesNo(input.metadata),
    synopsis: yesNo(input.synopsis),
    text: yesNo(input.text),
    notes: yesNo(input.notes),
    titlePrefix: input['title-prefix'],
    titleSuffix: input['title-suffix'],
    titleCase: input['title-case'],
    prefixCase: input['prefix-case'],
    suffixCase: input['suffix-case'],
    styles: partStyles(input),
    runIn: yesNo(input['run-in']),
    prefixInsideHashes: yesNo(input['prefix-inside-hashes']),
    suffixInsideHashes: yesNo(input['suffix-inside-hashes']),
    hashCount: hashes(input.hashes),
    overrideFormatting: yesNo(input['override-formatting']),
    textSpaceBefore: spaceBefore,
    textSpaceAfter: spaceAfter,
  };
  const { remove, add, ...given } = change;
  if (!remove && !add && Object.values(given).every((each) => each === undefined)) {
    printJson(await showLayout(held, input.layout, input.format));
    return;
  }
  const changed = await changeLayout(held, input.layout, change, input.format);
  if (remove) {
    await deleteAheadOfSave(`the section layout "${input.layout}"`, input, held);
  }
  await save(held, changed, input);
  if (input.add) {
    process.stderr.write(`${FROM_SCRATCH}\n`);
  }
}

/** Changes a section layout of a compile format of the project. */
export const layoutCommand = defineInputCommand({
  name: 'scriv-tools format layout',
  meta: {
    description: saves(
      'Change a section layout of a compile format of the project, by its name. Only the parts that you give change. ' +
        'With no change, it prints the layout as JSON, with the style of each of its parts. ' +
        '--add adds the layout first. --copy copies the layout, and changes the copy. ' +
        '--remove removes the layout, if no section type uses it.',
    ),
  },
  args: formatLayoutArgs,
  input: formatLayoutInput,
  run: runFormatLayout,
});
