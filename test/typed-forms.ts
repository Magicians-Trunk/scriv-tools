import type { BinderItem } from '../src/binder/binder-item.ts';
import type { TextPlace } from '../src/binder/selector.ts';
import type { EditingModel } from '../src/edit/editable.ts';
import type { WrittenParagraph } from '../src/edit/paragraph-edits.ts';
import { markdownItems, readItems, structuredItems } from '../src/markdown/item-forms.ts';
import { blockEdits } from '../src/markdown/block-edits.ts';
import { itemEdits } from '../src/markdown/item-edits.ts';
import { markdownEdits } from '../src/markdown/item-imports.ts';
import { readMarkdown } from '../src/markdown/read-markdown.ts';
import { styleRoles } from '../src/markdown/style-mapping.ts';

/** A compile that leaves every item out, so a form holds only the items' own words. */
const NO_COMPILE = { pieces: new Map<string, string[]>() };

/**
 * Items read to change through the typed forms, with no compile: their Markdown and their
 * structured paragraphs, and the edits a change to either comes to.
 */
export async function typedForms(model: EditingModel, found: BinderItem[], places?: TextPlace[]) {
  const roles = styleRoles(model.project);
  const items = await readItems(model, found, places);
  return {
    roles,
    items,
    markdown: markdownItems(items, roles, NO_COMPILE),
    structured: structuredItems(items, roles, NO_COMPILE),
    /** The edits the whole Markdown, changed, comes to. */
    markdownEdits: (markdown: string) => markdownEdits(model, items, markdown, roles),
    /** The edits that give items these paragraphs in place of the ones shown. */
    paragraphEdits: (changed: { item: string; paragraphs: WrittenParagraph[] }[]) =>
      itemEdits(model, items, changed, roles),
    /** The edits that give one item this Markdown, which names no item. */
    itemEdits: (item: string, markdown: string) =>
      blockEdits(model, items, [{ item, blocks: readMarkdown(markdown) }], roles),
  };
}
