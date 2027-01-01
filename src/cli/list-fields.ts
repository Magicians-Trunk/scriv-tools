/** The custom fields and the choices of a List field: the Custom Metadata pane. */
import { defineCommand } from '@magicians/command-line/commands';
import type { ArgsDef, CommandContext } from 'citty';
import { z } from 'zod';
import {
  addCustomFieldAt,
  addFieldChoice,
  changeCustomField,
  changeFieldChoice,
  customFieldChangeSchema,
  customFieldWithId,
  removeCustomField,
  removeFieldChoice,
} from '../binder/list-fields.ts';
import { entryChangeSchema } from '../binder/list-entries.ts';
import { CUSTOM_DATE, DATE_TYPES } from '../project/date-types.ts';
import { CUSTOM_FIELD_TYPES } from '../project/scrivx.ts';
import { projectAt } from './opened.ts';
import {
  argument,
  asksFirst,
  asksFirstInput,
  count,
  project,
  yesNo,
  yesNoOption,
  YES_NO,
} from './args.ts';
import { save, saving, savingInput } from './saving.ts';
import {
  changing,
  COLOR,
  colorOf,
  deleting,
  IF_THERE,
  placeOption,
  saves,
} from './list-options.ts';
import { defineInputCommand } from './input-command.ts';

const fieldId = argument('The ID of the custom field.');

/** The types of a custom field, as an option names them. */
const FIELD_TYPE_NAMES = `${CUSTOM_FIELD_TYPES.slice(0, -1).join(', ')} or ${CUSTOM_FIELD_TYPES.at(-1)}`;

/** The formats of a Date field, as an option names them. */
const DATE_TYPE_NAMES = `${DATE_TYPES.slice(0, -1).join(', ')} or ${CUSTOM_DATE}`;

/** What a change gives a custom field, as the library takes it. */
const fieldChange = customFieldChangeSchema.shape;

/** The arguments of `field add`. */
const fieldAddArgs = {
  project,
  title: argument('The title of the custom field.'),
  type: {
    type: 'string',
    description: `The type of the field: ${FIELD_TYPE_NAMES}. If you do not give it, the type is Text.`,
  },
  index: placeOption('it goes last'),
  ...saving,
} satisfies ArgsDef;

/** The whole input of `field add`, with the type as the library takes it. */
const fieldAddInput = z.object({
  project: z.string(),
  title: z.string(),
  type: fieldChange.type,
  index: z.string().optional(),
  ...savingInput,
});

/** Runs `field add` on its input, and prints the ID of the field. */
async function runFieldAdd(
  _context: CommandContext<typeof fieldAddArgs>,
  args: z.infer<typeof fieldAddInput>,
) {
  const at = count('index', args.index);
  const held = await projectAt(args.project);
  const id = addCustomFieldAt(held, args.title, args.type, at);
  await save(held, {}, args, { id });
}

/** The arguments of `field set`. */
const fieldSetArgs = {
  project,
  field: fieldId,
  title: { type: 'string', description: 'The title of the field.' },
  type: { type: 'string', description: `The type of the field: ${FIELD_TYPE_NAMES}.` },
  index: placeOption('it stays where it is'),
  wrap: yesNoOption('Wrap the text of a Text field: yes or no.'),
  color: {
    type: 'string',
    description: `The colour of the text of a Text field: ${COLOR}. "" removes the colour.`,
  },
  checked: yesNoOption('Tick a Checkbox field on the items that have no value: yes or no.'),
  none: {
    type: 'string',
    valueHint: 'text',
    description: 'The text that a List field shows for an item with no choice.',
  },
  'ignore-time-zone': yesNoOption('Record new dates of a Date field with no time zone: yes or no.'),
  'date-format': {
    type: 'string',
    description: `How a Date field shows its dates: ${DATE_TYPE_NAMES}. ${CUSTOM_DATE} uses --custom-format.`,
  },
  'custom-format': {
    type: 'string',
    valueHint: 'pattern',
    description: 'The custom format of a Date field, a date pattern such as yyyy-MM-dd.',
  },
  ...asksFirst,
  ...saving,
} satisfies ArgsDef;

/**
 * The whole input of `field set`, with the title, type, text for no choice and date formats as the
 * library takes them.
 */
const fieldSetInput = z.object({
  project: z.string(),
  field: z.string(),
  title: fieldChange.title,
  type: fieldChange.type,
  index: z.string().optional(),
  wrap: z.enum(YES_NO).optional(),
  color: z.string().optional(),
  checked: z.enum(YES_NO).optional(),
  none: fieldChange.none,
  'ignore-time-zone': z.enum(YES_NO).optional(),
  'date-format': fieldChange.dateType,
  'custom-format': fieldChange.dateFormat,
  ...asksFirstInput,
  ...savingInput,
});

/** Runs `field set` on its input. */
async function runFieldSet(
  _context: CommandContext<typeof fieldSetArgs>,
  args: z.infer<typeof fieldSetInput>,
) {
  const change = {
    title: args.title,
    type: args.type,
    at: count('index', args.index),
    wraps: yesNo(args.wrap),
    color: colorOf('color', args.color),
    defaultChecked: yesNo(args.checked),
    none: args.none,
    absolute: yesNo(args['ignore-time-zone']),
    dateType: args['date-format'],
    dateFormat: args['custom-format'],
  };
  await deleting(args, (held) => {
    const was = customFieldWithId(held, args.field);
    changeCustomField(held, args.field, change);
    return change.type === undefined || change.type === was.type
      ? undefined
      : `the values of the custom field "${was.title}" in all items`;
  });
}

/** The arguments of `field remove`. */
const fieldRemoveArgs = {
  project,
  field: fieldId,
  ...asksFirst,
  ...saving,
} satisfies ArgsDef;

/** The whole input of `field remove`. */
const fieldRemoveInput = z.object({
  project: z.string(),
  field: z.string(),
  ...asksFirstInput,
  ...savingInput,
});

/** Runs `field remove` on its input. */
async function runFieldRemove(
  _context: CommandContext<typeof fieldRemoveArgs>,
  args: z.infer<typeof fieldRemoveInput>,
) {
  await deleting(args, (held) => {
    const { title } = customFieldWithId(held, args.field);
    removeCustomField(held, args.field);
    return `the custom field "${title}", and its value from all items`;
  });
}

/** The arguments of `field choice`. */
const fieldChoiceArgs = {
  project,
  field: fieldId,
  choice: argument('The name of the choice.'),
  add: { type: 'boolean', description: 'Add a choice with this name.' },
  remove: { type: 'boolean', description: 'Remove the choice.' },
  name: { type: 'string', description: 'The new name of the choice.' },
  index: placeOption('a new choice goes last, and a choice stays where it is'),
  ...asksFirst,
  ...saving,
} satisfies ArgsDef;

/** The input of `field choice`, with the new name as the library takes it. */
const fieldChoiceValues = z.object({
  project: z.string(),
  field: z.string(),
  choice: z.string(),
  add: z.boolean().optional(),
  remove: z.boolean().optional(),
  name: entryChangeSchema.shape.name,
  index: z.string().optional(),
  ...asksFirstInput,
  ...savingInput,
});

/** The input of `field choice`. See `fieldChoiceInput`. */
type FieldChoiceInput = z.infer<typeof fieldChoiceValues>;

/**
 * Refuses what `--add` and `--remove` would drop: each other, a new name, and for `--remove`, a
 * place.
 */
function choiceTakesNoMore(
  input: FieldChoiceInput,
  context: z.core.$RefinementCtx<FieldChoiceInput>,
): void {
  if (input.add === true && input.remove === true) {
    context.addIssue({
      code: 'custom',
      path: ['remove'],
      message: 'give --add or --remove, not both',
    });
  }
  if (input.add === true && input.name !== undefined) {
    context.addIssue({
      code: 'custom',
      path: ['name'],
      message: 'it does not go with --add, since CHOICE names the new choice',
    });
  }
  if (input.remove === true) {
    for (const option of ['name', 'index'] as const) {
      if (input[option] !== undefined) {
        context.addIssue({
          code: 'custom',
          path: [option],
          message: 'it does not go with --remove',
        });
      }
    }
  }
}

/** The whole input of `field choice`. `--add` takes no new name, and `--remove` no name or place. */
const fieldChoiceInput = fieldChoiceValues.superRefine(choiceTakesNoMore);

/** Runs `field choice` on its input. */
async function runFieldChoice(
  _context: CommandContext<typeof fieldChoiceArgs>,
  args: FieldChoiceInput,
) {
  const { field, choice, name } = args;
  const at = count('index', args.index);
  if (args.remove) {
    await deleting(args, (held) => {
      removeFieldChoice(held, field, choice);
      return `the choice "${choice}", also from the items that have it`;
    });
    return;
  }
  await changing(args, (held) => {
    if (args.add) {
      addFieldChoice(held, field, choice, at);
    } else {
      changeFieldChoice(held, field, choice, { name, at });
    }
  });
}

/** The `field` commands. */
export const fieldCommand = defineCommand({
  meta: {
    description: 'Change the custom fields of the project.',
  },
  subCommands: {
    add: defineInputCommand({
      name: 'scriv-tools field add',
      meta: {
        description: `Add a custom field, and print its ID. ${IF_THERE('custom field')} A title in a different case is a difference. On stderr, the command prints the path of each file that it writes, and "removed" before the path of each file that it removes.`,
      },
      args: fieldAddArgs,
      input: fieldAddInput,
      run: runFieldAdd,
    }),
    set: defineInputCommand({
      name: 'scriv-tools field set',
      meta: {
        description: saves(
          'Change a custom field. Only the parts that you give change. ' +
            'The values of the field stay with a new title. ' +
            'A new type removes the values, and the settings of the old type.',
        ),
      },
      args: fieldSetArgs,
      input: fieldSetInput,
      run: runFieldSet,
    }),
    remove: defineInputCommand({
      name: 'scriv-tools field remove',
      meta: { description: saves('Remove a custom field, and its value from all items.') },
      args: fieldRemoveArgs,
      input: fieldRemoveInput,
      run: runFieldRemove,
    }),
    choice: defineInputCommand({
      name: 'scriv-tools field choice',
      meta: {
        description: saves(
          `Change a choice of a List field, by its name. --add adds the choice. ${IF_THERE('choice')} --remove removes it, also from the items that have it. A choice with a new name keeps its items. --add takes no --name, and --remove takes no --name or --index.`,
        ),
      },
      args: fieldChoiceArgs,
      input: fieldChoiceInput,
      run: runFieldChoice,
    }),
  },
});
