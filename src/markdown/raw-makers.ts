/** Who made the raw markup of an item, and what an ingest says of raw markup that has a form now. */
import type { BinderItem } from '../binder/binder-item.ts';

/**
 * Whether an ingest made all the raw markup of an item. The record of the files proves it. Where it does
 * not, this goes by the dates: an item that nobody changed since it was made has one date for both.
 *
 * @param made - The items that the record proves it of, by ID.
 */
export const madeByIngest = (
  { id, created, modified }: Pick<BinderItem, 'id' | 'created' | 'modified'>,
  made: ReadonlySet<string> = new Set(),
): boolean => made.has(id) || created === modified;

/** What an ingest says of an item whose raw markup is formatted text from now on. */
export const nowFormatted = (file: string, { title }: Pick<BinderItem, 'title'>): string =>
  `${file}: the raw markup of an earlier ingest in the item "${title}" is formatted text now, and the file compiles to the same Markdown. A snapshot keeps the text as it was.`;

/** What an ingest says of an item with such raw markup that a person may have typed, with what to do. */
export const staysRaw = (file: string, { title }: Pick<BinderItem, 'title'>): string =>
  `${file}: the item "${title}" has raw markup that a project can hold as formatted text. The ingest leaves it, since the item changed after it was made. To bring it in as formatted text, delete the raw markup in the item, and ingest the file again.`;
