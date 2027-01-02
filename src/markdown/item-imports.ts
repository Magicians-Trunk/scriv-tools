/**
 * The forms of items, read back: the edits an edited form comes to, and the items it refuses,
 * so that an import never quietly writes other text than its file says.
 */
import { z } from 'zod';
import type { BinderItem } from '../binder/binder-item.ts';
import { typedByPerson } from '../edit/editable.ts';
import { isSealedMarkdown, readItemsMarkdown } from './items-markdown.ts';
import { writtenItemsSchema } from './written-paragraphs-schema.ts';
import { orStop } from './markdown-tree.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { usualFormat } from '../compile/quote-space.ts';
import { styleEnds } from './style-ends.ts';
import type { StyleRoles } from './style-mapping.ts';
import { blocksOf, readItems, shownOf, wholeOf } from './item-forms.ts';
import type { ImportEdits, ItemParagraphs, ItemsForm, ItemsModel, ReadItem } from './item-forms.ts';
import { sortedForms } from './import-refusals.ts';
import type { ImportOptions } from './import-refusals.ts';
import { blockEdits } from './block-edits.ts';
import { itemEdits } from './item-edits.ts';

/**
 * Whether the project has what a form holds for an item, so that its edits are none. It makes them in
 * a copy of the styles, which an edit can add to.
 */
async function isInPlace(
  model: ItemsModel,
  roles: StyleRoles,
  editsOf: (trial: ItemsModel, trialRoles: StyleRoles) => Promise<ImportEdits>,
): Promise<boolean> {
  const project = { ...model.project, styles: [...model.project.styles] };
  const { edits, refused } = await editsOf({ ...model, project }, { ...roles });
  return edits.length + refused.length === 0;
}

/**
 * The edits a structured form exported with compiled text comes to, item by item. It refuses any
 * item whose compiled text changed or, unless `options` force it, that changed after the export. See
 * `sortedForms` for the rest.
 */
export async function structuredEdits(
  model: ItemsModel,
  items: ReadItem[],
  structured: ItemParagraphs[],
  roles: StyleRoles,
  options: ImportOptions = {},
): Promise<ImportEdits> {
  const { toTake, refused } = await sortedForms(structured, {
    ...options,
    items,
    shown: (each) => shownOf(each, roles),
    whole: (each) => wholeOf(each, roles),
    isAsExported: false,
    isHeld: (form, now) =>
      isInPlace(model, roles, (trial, trialRoles) => itemEdits(trial, [now], [form], trialRoles)),
  });
  const made = await itemEdits(model, items, toTake, roles);
  return {
    ...made,
    edits: await typedByPerson(model.documents.promises, made.edits),
    refused: [...refused, ...made.refused],
  };
}

/**
 * The edits a Markdown form exported with compiled text comes to, item by item. It refuses any
 * item whose compiled block changed or, unless `options` force it, that changed after the export. See
 * `sortedForms` for the rest.
 */
export async function markdownEdits(
  model: ItemsModel,
  items: ReadItem[],
  markdown: string,
  roles: StyleRoles,
  options: ImportOptions = {},
): Promise<ImportEdits> {
  let read: ReturnType<typeof readItemsMarkdown> = [];
  const problems: string[] = [];
  orStop(
    () => {
      read = readItemsMarkdown(markdown, roles);
    },
    (problem) => problems.push(problem),
  );
  if (problems.length > 0) {
    return { edits: [], problems, refused: [] };
  }
  const ends = styleEnds(await usualFormat(model.project), roles);
  const reading = { keepsLineEnds: true, ends };
  const { toTake: groups, refused } = await sortedForms(read, {
    ...options,
    items,
    shown: (each) => blocksOf(each, roles),
    whole: (each) => wholeOf(each, roles),
    isAsExported: isSealedMarkdown(markdown),
    isHeld: (form, now) =>
      isInPlace(model, roles, (trial, trialRoles) =>
        blockEdits(trial, [now], [form], trialRoles, reading),
      ),
  });
  const {
    left: _left,
    unknownLevels: _levels,
    ...made
  } = await blockEdits(model, items, groups, roles, reading);
  const changed = new Set(made.edits.map(({ item }) => item));
  const renumbered = groups
    .filter(({ item }) => changed.has(item))
    .flatMap((each) => each.renumbered);
  return {
    ...made,
    refused: [...refused, ...made.refused],
    ...(renumbered.length > 0 ? { renumbered } : {}),
  };
}

/** The structured form a `.json` file holds. A file that is not JSON, or not of an export, stops. */
function structuredForm(file: string, content: string): ItemParagraphs[] {
  let held;
  try {
    held = JSON.parse(content);
  } catch {
    throw new EditError(`${file} is not JSON.`);
  }
  const read = writtenItemsSchema.safeParse(held);
  if (!read.success) {
    throw new EditError(
      `${file} does not hold the items of an export. Correct each place below:\n${z.prettifyError(read.error)}`,
    );
  }
  return held;
}

/**
 * The edits an edited form of items comes to: the structured form for a `.json` file, and
 * Markdown for any other. The CLI reads the items again first. It refuses an item with no seal,
 * or one that changed after the export, unless `options` force it.
 */
export async function importItems(
  model: ItemsModel,
  items: BinderItem[],
  { file, content }: { file: string; content: string },
  { places, selector, roles }: ItemsForm,
  options: ImportOptions = {},
): Promise<ImportEdits> {
  const read = await readItems(model, items, places, selector);
  if (!file.endsWith('.json')) {
    return await markdownEdits(model, read, content, roles, options);
  }
  return await structuredEdits(model, read, structuredForm(file, content), roles, options);
}
