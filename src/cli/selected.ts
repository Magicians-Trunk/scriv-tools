/** The selectors of the commands: their arguments, and the items and text they name. */
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import { z } from 'zod';
import { readForEditing } from '../edit/editable.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import {
  findItems,
  findOneItem,
  findText,
  parseSelector,
  SELECTOR_FORM,
  SELECTOR_WORDS,
  SelectorError,
} from '../binder/selector.ts';
import type { ItemSelector, Selector } from '../binder/selector.ts';
import { flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import type { WordsArgDef } from './input-command.ts';
import { projectAt } from './opened.ts';

/** The forms of a selector that name items, as a usage writes them. */
const ITEM_FORMS = 'id:<ID>, path:<binder path> or field:<field ID>=<value>';

/** The selector of a command that acts on items, or on a section or paragraphs in them. */
export const itemSelector = {
  type: 'positional',
  description:
    `The items, as a selector: ${ITEM_FORMS}. ` +
    'After it, you can add heading:<text> or text:<text> to select a section or paragraphs in the items. ' +
    'A text form alone selects in the whole project.',
  required: true,
  words: SELECTOR_WORDS,
  form: SELECTOR_FORM,
} as const satisfies WordsArgDef;

/**
 * The selector of a command that acts only on whole items: one item form, with no text form. It
 * takes the words of any selector, so that a text form stops the command as a selector's error.
 */
export const wholeItemSelector = {
  type: 'positional',
  description: `The item, as a selector: ${ITEM_FORMS}. The command acts on the whole item, so it takes no heading:<text> or text:<text>.`,
  required: true,
  words: SELECTOR_WORDS,
  form: SELECTOR_FORM,
} as const satisfies WordsArgDef;

/** The input of a selector: its words, in their order. */
export const selectorInput = z.array(z.string());

/** The project and the selector of a command's input, with the project read for editing. */
export async function selected(
  input: { project: string; selector: readonly string[] },
  options?: Parameters<typeof projectAt>[1],
) {
  const opened = await projectAt(input.project, options);
  return {
    project: opened,
    model: await readForEditing(opened),
    selector: parseSelector(input.selector),
  };
}

/** A project read for editing, whose items and text a selector names. */
export type SelectedFrom = Awaited<ReturnType<typeof readForEditing>>;

/** The items an item form names, or every item in the project when there is none. */
const itemsOf = async (
  { project: held, documents }: SelectedFrom,
  items: ItemSelector | undefined,
) => (items ? await findItems(held, documents.promises, items) : flatten(held.binder));

// oxlint-disable-next-line magicians/no-product-comparisons -- Scrivener's Search Binder Selection Only is the option that the search follows, to match L&L manual 11.1.2, Options
/**
 * What a selector names. Without a text form, `found` is the items that the item form names. With
 * one, `places` has the paragraphs that it names, and `found` has each item that it looked in: the
 * items the item form names and all their subdocuments, as Scrivener's Search Binder Selection Only
 * takes them.
 */
export async function select(model: SelectedFrom, { items, within }: Selector) {
  const named = await itemsOf(model, items);
  if (!within) {
    return { found: named };
  }
  const found = [...new Set(flatten(named))];
  return { found, places: await findText(found, model.documents.promises, within) };
}

/**
 * The items a search names. With a text form, it is each item whose text the form names. Without
 * one, it is the items that the item form names.
 */
export async function searched(model: SelectedFrom, selector: Selector): Promise<BinderItem[]> {
  const { found, places } = await select(model, selector);
  return places ? [...new Set(places.map(({ item }) => item))] : found;
}

/**
 * The one item a selector names, for a command that acts only on whole items. A text form alone
 * names no item, and one after an item form names part of an item, so either stops.
 */
export async function onlyItem(
  { project: held, documents }: SelectedFrom,
  { items, within }: Selector,
): Promise<BinderItem> {
  if (!items) {
    throw new SelectorError('This command takes one item, so its selector needs an item form.');
  }
  if (within) {
    throw new SelectorError(
      `This command acts on the whole item, so its selector takes one item form alone: ${ITEM_FORMS}.`,
    );
  }
  return await findOneItem(held, documents.promises, items);
}

/** Stops unless the project has a custom field with the ID that `--field` gives, and says which. */
export function fieldOf({ customFields }: Pick<Project, 'customFields'>, id: string): void {
  if (customFields.some((field) => field.id === id)) {
    return;
  }
  const held = customFields.map((field) => field.id).join(', ');
  const has = held
    ? `The project has these field IDs: ${held}.`
    : 'The project has no custom fields.';
  throw new UsageError(
    `There is no custom field with the ID "${id}". ${has}`,
    ['field'],
    EXIT.notFound,
  );
}
