/**
 * The binder IDs of the items that changes to compiled files make. The same change gives the same ID
 * each time, so an item that comes in twice, from the same change to two sets of files, is one item.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import { flatten } from '../project/project.ts';
import { freeId } from '../project/project-ids.ts';

/**
 * Gives a new item its binder ID.
 *
 * @param file - Its compiled file, by its path from the output.
 * @param text - Its Markdown in the file.
 * @param before - The Markdown of the parts of the file before it, as one of them can read the same.
 */
export type NewItemIds = (file: string, text: string, before: readonly string[]) => string;

/** The IDs of new items of a project whose binders hold others. No new item takes the ID of one of those. */
export function newItemIds(...binders: (readonly BinderItem[])[]): NewItemIds {
  const held = new Set(binders.flatMap((items) => flatten([...items]).map(({ id }) => id)));
  return (file, text, before) => {
    // The empty lines at the end of a part come from what follows it.
    const own = text.trimEnd();
    const nth = before.filter((other) => other.trimEnd() === own).length;
    return freeId(JSON.stringify([file, own, nth]), held);
  };
}
