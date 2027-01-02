/** Whether a file of an export still holds the text that the export wrote, or an edit of a person. */
import { z } from 'zod';
import { sealOf } from '../compile/item-compile.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { ItemParagraphs } from './item-forms.ts';
import { itemPartSchema } from './item-part.ts';
import { isSealedMarkdown } from './items-markdown.ts';
import { writtenParagraphSchema } from './written-paragraphs-schema.ts';

/** Paragraphs of the structured form that an import can read. It gives them as they are, for their seal. */
const paragraphsSchema = z.array(
  z.custom<WrittenParagraph>((value) => writtenParagraphSchema.safeParse(value).success),
);

/** What each item of the structured form holds, by the keys that an export writes and no other. */
const exportedItemsSchema = z.array(
  z.strictObject({
    item: z.string(),
    title: z.string(),
    seal: z.string(),
    paragraphs: paragraphsSchema,
    part: itemPartSchema.optional(),
    compiled: z.unknown(),
    exported: z.string(),
  }),
);

/** The items of a structured form, or none where the text holds more than an export writes, or less. */
function exportedItems(content: string): z.infer<typeof exportedItemsSchema> | undefined {
  try {
    return exportedItemsSchema.safeParse(JSON.parse(content)).data;
  } catch {
    return undefined;
  }
}

/** Whether the structured form in a file is as an export wrote it, by the seal over each item. */
const isSealedJson = (content: string): boolean =>
  exportedItems(content)?.every(({ exported, ...item }) => sealOf(item) === exported) ?? false;

/** Whether a file is the structured form, by its extension. Any other file holds Markdown. */
const isStructured = (file: string) => file.endsWith('.json');

/**
 * Whether a file of an export holds nothing that an import passes over, such as another title or a key
 * of a person's own. The Markdown has no such part.
 *
 * @param file - The file.
 * @param content - What it holds.
 * @param now - The items as an export writes them now.
 */
export function isInForm(file: string, content: string, now: readonly ItemParagraphs[]): boolean {
  const titles = new Map(now.map(({ item, title }) => [item, title]));
  return (
    !isStructured(file) ||
    (exportedItems(content)?.every(({ item, title }) => titles.get(item) === title) ?? false)
  );
}

/**
 * Whether a file holds what an export wrote to it, as its seals say. A file that no export wrote has
 * none.
 *
 * @param file - The file, whose extension tells its form: the structured form for `.json`, and
 *   Markdown for any other.
 * @param content - What it holds.
 */
export const isAsExported = (file: string, content: string): boolean =>
  isStructured(file) ? isSealedJson(content) : isSealedMarkdown(content);
