/** The binder: items added, moved, trashed, deleted, converted, changed and copied. */
import type { ArgsDef, CommandContext } from 'citty';
import { UsageError } from '@magicians/command-line/errors';
import { z } from 'zod';
import { addBinderItem, binderPlace, newItemSchema } from '../binder/binder-edit.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { deleteItem, emptyTrash, moveItem, trashItem } from '../binder/binder-place.ts';
import { convertItem } from '../binder/binder-convert.ts';
import { shownTitle, titled } from '../binder/item-refused.ts';
import { templateId } from '../binder/template-settings.ts';
import { readForEditing } from '../edit/editable.ts';
import { findItem, indexBinder } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { leftoversToRemove } from '../project/sitting-files.ts';
import { defaultTemplateFor, newFromTemplate } from '../project/template-items.ts';
import { projectAt } from './opened.ts';
import { parseSelector, SelectorError } from '../binder/selector.ts';
import { showItem } from '../project/shown-item.ts';
import {
  project,
  asOption,
  count,
  oneOf,
  asksFirst,
  asksFirstInput,
  deleteAheadOfSave,
  place,
  selectorOption,
} from './args.ts';
import { wholeItemSelector, selected, selectorInput, onlyItem } from './selected.ts';
import {
  projectFor,
  save,
  SAVED,
  saving,
  savingInput,
  tell,
  wrote,
  writing,
  writingInput,
} from './saving.ts';
import { defineInputCommand } from './input-command.ts';
import { copyCommand } from './copy.ts';
import { itemSetCommand } from './item-set.ts';

/** What `--to` names an item becomes: a folder, or a file (a text). */
const CONVERTED = { folder: 'Folder', text: 'Text' } as const;

/** The item a command adds under: the top of the binder, which no selector names, or a selector's. */
async function parentOf(input: {
  project: string;
  selector?: readonly string[] | undefined;
  top?: boolean | undefined;
}) {
  const { project: dir, selector: words, top } = input;
  if (words !== undefined && !top) {
    const { model, selector } = await selected({ project: dir, selector: words });
    return { opened: model.project, parent: await onlyItem(model, selector) };
  }
  if (!top) {
    throw new SelectorError(
      'Give a selector for the item to add the new item under, or use --top.',
    );
  }
  if (words !== undefined) {
    throw new SelectorError(
      '--top adds the item at the top of the binder. Do not give a selector.',
    );
  }
  return { opened: await projectAt(dir), parent: 'top' as const };
}

/** The selector `add` takes: the item to add under, or none with `--top`. */
const addSelector = {
  ...wholeItemSelector,
  description: `${wholeItemSelector.description} Do not give one with --top.`,
  required: false,
} as const;

/** The arguments of `item add`. */
const itemAddArgs = {
  project,
  selector: addSelector,
  top: {
    type: 'boolean',
    description:
      'Add the item at the top of the binder, above the Draft folder. Do not give a selector.',
  },
  folder: { type: 'boolean', description: 'Add a binder folder, not a text item.' },
  plain: {
    type: 'boolean',
    description: 'Add a plain text item, also where new items come from a default template.',
  },
  template: selectorOption(
    'The template in the Templates folder to copy, with all items under it, as a selector.',
  ),
  title: {
    type: 'string',
    description:
      'The title of the new item. If you do not give it, a copy of a template keeps the title of the template.',
  },
  index: place('the new item', 'under its parent'),
  ...saving,
} satisfies ArgsDef;

/** The whole input of `item add`, with the title of the new item. */
const itemAddInput = z.object({
  project: z.string(),
  selector: selectorInput.optional(),
  top: z.boolean().optional(),
  folder: z.boolean().optional(),
  plain: z.boolean().optional(),
  template: z.string().optional(),
  title: newItemSchema.shape.title,
  index: z.string().optional(),
  ...savingInput,
});

/**
 * The ID of the template that the new item is a copy of: the one that `--template` names, or for a
 * text, the default template of the folder it goes in. None for a folder and a plain text.
 */
async function templateFor(
  opened: Project,
  parent: BinderItem | 'top',
  { folder, plain, template }: z.infer<typeof itemAddInput>,
): Promise<string | undefined> {
  if ([folder, plain, template !== undefined].filter(Boolean).length > 1) {
    throw new UsageError('Give only one of --folder, --plain and --template.', [
      'folder',
      'plain',
      'template',
    ]);
  }
  if (template !== undefined) {
    const model = await readForEditing(opened);
    return await asOption('template', async () =>
      templateId(opened, await onlyItem(model, parseSelector([template]))),
    );
  }
  return folder || plain || parent === 'top' ? undefined : defaultTemplateFor(opened, parent)?.id;
}

/** Adds a copy of a template, with the title that the command line gives, and saves the project. */
async function addFromTemplate(
  opened: Project,
  template: string,
  parent: BinderItem | 'top',
  args: z.infer<typeof itemAddInput>,
) {
  const index = count('index', args.index);
  const target = projectFor(opened, args);
  await leftoversToRemove(target, args['remove-leftovers']);
  const where = parent === 'top' ? { index: 0 } : binderPlace(parent, index);
  const { id, documents, written } = await newFromTemplate(target, template, where);
  if (args.title !== undefined) {
    findItem(indexBinder(target.binder), id).title = args.title;
  }
  await save(target, { documents }, args, { id, written });
}

/** Runs `item add` on its input. */
async function runItemAdd(
  _context: CommandContext<typeof itemAddArgs>,
  args: z.infer<typeof itemAddInput>,
) {
  const { opened, parent } = await parentOf(args);
  const template = await templateFor(opened, parent, args);
  if (template !== undefined) {
    await addFromTemplate(opened, template, parent, args);
    return;
  }
  const index = count('index', args.index);
  const type = args.folder ? 'Folder' : 'Text';
  const item = await titled(opened, () =>
    addBinderItem(opened, parent, { type, title: args.title, index }),
  );
  await save(opened, {}, args, { id: item.id });
}

/** The arguments of `item show`. */
const itemShowArgs = { project, selector: wholeItemSelector, ...writing } satisfies ArgsDef;

/** The whole input of `item show`. */
const itemShowInput = z.object({ project: z.string(), selector: selectorInput, ...writingInput });

/** Runs `item show` on its input. */
async function runItemShow(
  _context: CommandContext<typeof itemShowArgs>,
  args: z.infer<typeof itemShowInput>,
) {
  const { model, selector } = await selected(args);
  const target = projectFor(model.project, args);
  const written = await showItem(target, (await onlyItem(model, selector)).id);
  tell(wrote(written), args);
}

/** The arguments of `item move`. */
const itemMoveArgs = {
  project,
  selector: wholeItemSelector,
  to: { ...selectorOption('The new parent item, as a selector.'), required: true },
  index: place('the item', 'under the new parent'),
  ...saving,
} satisfies ArgsDef;

/** The whole input of `item move`. */
const itemMoveInput = z.object({
  project: z.string(),
  selector: selectorInput,
  to: z.string(),
  index: z.string().optional(),
  ...savingInput,
});

/** Runs `item move` on its input. */
async function runItemMove(
  _context: CommandContext<typeof itemMoveArgs>,
  args: z.infer<typeof itemMoveInput>,
) {
  const { model, selector } = await selected(args);
  const parent = await asOption('to', () => onlyItem(model, parseSelector([args.to])));
  const item = await onlyItem(model, selector);
  const where = binderPlace(parent, count('index', args.index));
  await titled(model.project, () => moveItem(model.project, item, where));
  await save(model.project, {}, args);
}

/** The arguments of `item trash`. */
const itemTrashArgs = { project, selector: wholeItemSelector, ...saving } satisfies ArgsDef;

/** The whole input of `item trash`. */
const itemTrashInput = z.object({ project: z.string(), selector: selectorInput, ...savingInput });

/** Runs `item trash` on its input. */
async function runItemTrash(
  _context: CommandContext<typeof itemTrashArgs>,
  args: z.infer<typeof itemTrashInput>,
) {
  const { model, selector } = await selected(args);
  const item = await onlyItem(model, selector);
  await titled(model.project, () => trashItem(model.project, item));
  await save(model.project, {}, args);
}

/** The arguments of `item delete`. */
const itemDeleteArgs = {
  project,
  selector: wholeItemSelector,
  ...asksFirst,
  ...saving,
} satisfies ArgsDef;

/** The whole input of `item delete`. */
const itemDeleteInput = z.object({
  project: z.string(),
  selector: selectorInput,
  ...asksFirstInput,
  ...savingInput,
});

/** Runs `item delete` on its input. */
async function runItemDelete(
  _context: CommandContext<typeof itemDeleteArgs>,
  args: z.infer<typeof itemDeleteInput>,
) {
  const { model, selector } = await selected(args);
  const item = await onlyItem(model, selector);
  await titled(model.project, () => deleteItem(model.project, item));
  const what = `"${await shownTitle(model.project, item)}" and all items under it`;
  await deleteAheadOfSave(what, args, model.project);
  await save(model.project, {}, args);
}

/** The arguments of `trash empty`. */
const trashEmptyArgs = { project, ...asksFirst, ...saving } satisfies ArgsDef;

/** The whole input of `trash empty`. */
const trashEmptyInput = z.object({ project: z.string(), ...asksFirstInput, ...savingInput });

/** Runs `trash empty` on its input. */
async function runTrashEmpty(
  _context: CommandContext<typeof trashEmptyArgs>,
  args: z.infer<typeof trashEmptyInput>,
) {
  const opened = await projectAt(args.project);
  emptyTrash(opened);
  await deleteAheadOfSave('all items in the Trash', args, opened);
  await save(opened, {}, args);
}

/** The arguments of `item convert`. */
const itemConvertArgs = {
  project,
  selector: wholeItemSelector,
  to: {
    type: 'string',
    valueHint: 'folder|text',
    description: 'What the item becomes: folder or text.',
    required: true,
  },
  ...saving,
} satisfies ArgsDef;

/** The whole input of `item convert`. */
const itemConvertInput = z.object({
  project: z.string(),
  selector: selectorInput,
  to: z.string(),
  ...savingInput,
});

/** Runs `item convert` on its input. */
async function runItemConvert(
  _context: CommandContext<typeof itemConvertArgs>,
  args: z.infer<typeof itemConvertInput>,
) {
  const { model, selector } = await selected(args);
  const to = oneOf('to', ['folder', 'text'] as const, args.to)!;
  const item = await onlyItem(model, selector);
  await titled(model.project, () => convertItem(item, CONVERTED[to]));
  await save(model.project, {}, args);
}

/** The commands that change the binder: the item commands on whole items, and the command that empties the Trash. */
export const binderCommands = {
  add: defineInputCommand({
    name: 'scriv-tools item add',
    meta: {
      description:
        'Add a text item or a binder folder under the item that a selector names, and print the ID of the new item. In a folder with a default template, a new text item is a copy of the template. Other new items get the label and status that the project gives to new items. On stderr, the command prints the path of each file that it writes, and "removed" before the path of each file that it removes.',
    },
    args: itemAddArgs,
    input: itemAddInput,
    run: runItemAdd,
  }),
  show: defineInputCommand({
    name: 'scriv-tools item show',
    meta: {
      description: `Set the item that Scrivener opens the project on, in the editor and in the binder. ${SAVED}`,
    },
    args: itemShowArgs,
    input: itemShowInput,
    run: runItemShow,
  }),
  move: defineInputCommand({
    name: 'scriv-tools item move',
    meta: {
      description: `Move the item that a selector names under a different item. ${SAVED}`,
    },
    args: itemMoveArgs,
    input: itemMoveInput,
    run: runItemMove,
  }),
  trash: defineInputCommand({
    name: 'scriv-tools item trash',
    meta: { description: `Move the item that a selector names to the Trash. ${SAVED}` },
    args: itemTrashArgs,
    input: itemTrashInput,
    run: runItemTrash,
  }),
  delete: defineInputCommand({
    name: 'scriv-tools item delete',
    meta: {
      description: `Delete the item that a selector names, and all items under it. The item must be in the Trash. You cannot undo a delete, so the command asks first. ${SAVED}`,
    },
    args: itemDeleteArgs,
    input: itemDeleteInput,
    run: runItemDelete,
  }),
  'empty-trash': defineInputCommand({
    name: 'scriv-tools trash empty',
    meta: {
      description: `Delete all items in the Trash. You cannot undo a delete, so the command asks first. ${SAVED}`,
    },
    args: trashEmptyArgs,
    input: trashEmptyInput,
    run: runTrashEmpty,
  }),
  convert: defineInputCommand({
    name: 'scriv-tools item convert',
    meta: {
      description: `Change the item that a selector names into a binder folder or a text item. Only the type of the item changes. ${SAVED}`,
    },
    args: itemConvertArgs,
    input: itemConvertInput,
    run: runItemConvert,
  }),
  set: itemSetCommand,
  copy: copyCommand,
};
