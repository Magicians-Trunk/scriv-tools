/** `item set`: the details of an item, and its template settings. */
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { z } from 'zod';
import { itemDetailsSchema, setItemDetails } from '../binder/binder-edit.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { DefaultTemplateError, setTemplates } from '../binder/template-settings.ts';
import type { TemplateChange } from '../binder/template-settings.ts';
import type { EditingModel } from '../edit/editable.ts';
import { parseSelector } from '../binder/selector.ts';
import { asOption, project, selectorOption, yesNo, YES_NO } from './args.ts';
import { onlyItem, selected, selectorInput, wholeItemSelector } from './selected.ts';
import type { SelectedFrom } from './selected.ts';
import { SAVED, save, saving, savingInput } from './saving.ts';
import { defineInputCommand } from './input-command.ts';

/** The template a selector names, when the command line names one. `""` names none, for plain text. */
async function templateOf(model: SelectedFrom, given: string | undefined) {
  if (given === undefined) {
    return undefined;
  }
  if (given === '') {
    return null;
  }
  return await asOption('default-template', () => onlyItem(model, parseSelector([given])));
}

/**
 * Sets an item's template settings. It tells a template they do not take as
 * --default-template's.
 */
function settingTemplates(model: EditingModel, item: BinderItem, change: TemplateChange) {
  try {
    setTemplates(model.project, item, change);
  } catch (error) {
    if (!(error instanceof DefaultTemplateError)) {
      throw error;
    }
    throw new UsageError(error.message, ['default-template']);
  }
}

/** The arguments of `item set`. */
const itemSetArgs = {
  project,
  selector: wholeItemSelector,
  field: {
    type: 'string',
    valueHint: 'field ID',
    description: 'The ID of a custom field, to set to --value.',
  },
  value: {
    type: 'string',
    description: 'The value of the custom field. If you do not give it, the field becomes empty.',
  },
  title: { type: 'string', description: 'The title of the item.' },
  synopsis: { type: 'string', description: 'The synopsis of the item.' },
  notes: {
    type: 'string',
    description: 'The notes of the item. They replace the notes that the item has.',
  },
  label: { type: 'string', description: 'A label, by its name. "" removes the label.' },
  status: { type: 'string', description: 'A status, by its name. "" removes the status.' },
  section: {
    type: 'string',
    description:
      'A section type, by its name. "" lets the binder structure decide the section type.',
  },
  compile: {
    type: 'string',
    valueHint: 'yes|no',
    description: 'Include the item in the compile: yes or no.',
  },
  'templates-folder': {
    type: 'string',
    valueHint: 'yes|no',
    description:
      'Make the item the Templates folder of the project: yes or no. The Templates folder is a binder folder outside the Draft folder and the Trash.',
  },
  'default-template': selectorOption(
    'The template in the Templates folder that new subdocuments of the item come from, as a selector. "" makes new subdocuments plain text items.',
  ),
  ...saving,
} satisfies ArgsDef;

/** What `item set` changes of an item, as the library takes it. */
const details = itemDetailsSchema.shape;

/** The custom field that `item set` sets, as the library takes it. */
const customField = details.field.unwrap().shape;

/** The whole input of `item set`, with what it changes of the item as the library takes it. */
const itemSetInput = z.object({
  project: z.string(),
  selector: selectorInput,
  field: customField.id.optional(),
  value: customField.value,
  title: details.title,
  synopsis: details.synopsis,
  notes: details.notes,
  label: details.label,
  status: details.status,
  section: details.section,
  compile: z.enum(YES_NO).optional(),
  'templates-folder': z.enum(YES_NO).optional(),
  'default-template': z.string().optional(),
  ...savingInput,
});

/** Runs `item set` on its input. */
async function runItemSet(
  _context: CommandContext<typeof itemSetArgs>,
  args: z.infer<typeof itemSetInput>,
) {
  const { model, selector } = await selected(args);
  const { field, value } = args;
  const item = await onlyItem(model, selector);
  const defaultTemplate = await templateOf(model, args['default-template']);
  const change = await setItemDetails(model, item, {
    ...args,
    include: yesNo(args.compile),
    field: field === undefined ? undefined : { id: field, value },
  });
  settingTemplates(model, item, {
    templatesFolder: yesNo(args['templates-folder']),
    defaultTemplate,
  });
  await save(model.project, change, args);
}

/** `item set`: changes the details of an item. */
export const itemSetCommand = defineInputCommand({
  name: 'scriv-tools item set',
  meta: {
    description: `Change the item that a selector names. Only the parts that you give change. ${SAVED}`,
  },
  args: itemSetArgs,
  input: itemSetInput,
  run: runItemSet,
});
