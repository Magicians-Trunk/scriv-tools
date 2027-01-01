/** `format style`: what a compile format writes around text in a style. */
import type { ArgsDef, CommandContext } from 'citty';
import { z } from 'zod';
import { changeFormatStyle, formatStyleChangeSchema } from '../compile/format-changes.ts';
import { projectAt } from './opened.ts';
import { STYLE_TYPES } from '../project/project-styles.ts';
import {
  asksFirst,
  asksFirstInput,
  deleteAheadOfSave,
  project,
  format,
  yesNo,
  YES_NO,
} from './args.ts';
import { save, saving, savingInput } from './saving.ts';
import { formatInput, saves, spaceFlags, spaces, yesNoFlag } from './format-options.ts';
import { defineInputCommand } from './input-command.ts';

/** The arguments of `format style`. */
const formatStyleArgs = {
  project,
  style: { type: 'positional', description: 'The name of the style.', required: true },
  format,
  add: {
    type: 'string',
    valueHint: 'type',
    description: `Add the style first, with this type: ${STYLE_TYPES.join(', ')}. If the project has no style with this name, the command adds it to the project too.`,
  },
  remove: { type: 'boolean', description: 'Remove the style from the format.' },
  prefix: { type: 'string', description: 'The text before each run of text in the style.' },
  suffix: { type: 'string', description: 'The text after each run of text in the style.' },
  'line-prefix': {
    type: 'string',
    description: 'The text at the start of each line in the style.',
  },
  'line-suffix': {
    type: 'string',
    description: 'The text at the end of each line in the style.',
  },
  'delete-text': yesNoFlag('Leave the text in the style out of the compile'),
  'raw-markup': yesNoFlag(
    "Write the text in the style as it is, because it is the writer's own markup",
  ),
  ...spaceFlags('in the formatting of the style'),
  ...asksFirst,
  ...saving,
} satisfies ArgsDef;

/** What `format style` changes of a style, as the library takes it. */
const styleChange = formatStyleChangeSchema.shape;

/** The whole input of `format style`, with what it changes of the style as the library takes it. */
const formatStyleInput = z.object({
  ...formatInput,
  style: z.string(),
  add: styleChange.add,
  remove: styleChange.remove,
  prefix: styleChange.prefix,
  suffix: styleChange.suffix,
  'line-prefix': styleChange.paraPrefix,
  'line-suffix': styleChange.paraSuffix,
  'delete-text': z.enum(YES_NO).optional(),
  'raw-markup': z.enum(YES_NO).optional(),
  'space-before': z.string().optional(),
  'space-after': z.string().optional(),
  ...asksFirstInput,
  ...savingInput,
});

/** Runs `format style`. Its input fits its schema, so `--add` names a type of style. */
async function runFormatStyle(
  _context: CommandContext<typeof formatStyleArgs>,
  input: z.infer<typeof formatStyleInput>,
) {
  const held = await projectAt(input.project);
  const change = {
    add: input.add,
    remove: input.remove,
    prefix: input.prefix,
    suffix: input.suffix,
    paraPrefix: input['line-prefix'],
    paraSuffix: input['line-suffix'],
    deleteText: yesNo(input['delete-text']),
    rawMarkup: yesNo(input['raw-markup']),
    ...spaces(input),
  };
  const changed = await changeFormatStyle(held, input.style, change, input.format);
  if (input.remove) {
    await deleteAheadOfSave(`the style "${input.style}" of the compile format`, input, held);
  }
  await save(held, changed, input);
}

/** Changes a style of a compile format of the project. */
export const formatStyleCommand = defineInputCommand({
  name: 'scriv-tools format style',
  meta: {
    description: saves(
      'Change a style of a compile format of the project, by its name. Only the parts that you give change. ' +
        'The style of a format tells the compile what to write around text in the project style with the same name.',
    ),
  },
  args: formatStyleArgs,
  input: formatStyleInput,
  run: runFormatStyle,
});
