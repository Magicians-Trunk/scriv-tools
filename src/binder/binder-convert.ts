/** The conversion of an item between a text and a folder, as Convert to Folder and to File do. */
import type { BinderItem } from './binder-item.ts';
import type { NewItem } from './binder-edit.ts';
import { ItemRefusedError } from './item-refused.ts';

/**
 * Converts a text to a folder or a folder to a text, as Scrivener's Convert to Folder and Convert to
 * File do: only the item's type changes. Its text, synopsis, notes and the items under it stay,
 * and a text with items under it is a file group.
 *
 * @param item - The text or folder to convert.
 * @param to - What it becomes.
 * @throws {@link ItemRefusedError} When the item is neither a text nor a folder, such as the Draft.
 */
export function convertItem(item: BinderItem, to: NewItem['type']): void {
  if (item.type !== 'Text' && item.type !== 'Folder') {
    throw new ItemRefusedError(
      item,
      'is neither a text nor a folder, so scriv-tools cannot convert it.',
    );
  }
  item.type = to;
  item.textSettings ??= { textSelection: [0, 0] };
}
