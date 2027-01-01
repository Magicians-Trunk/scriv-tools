/**
 * The metadata that a change leaves an item. Scrivener writes no metadata element for an item that
 * has none, so an item that a change leaves with none has no `metadata`.
 */
import { same } from '../rtf/rich-text.ts';
import { emptyMetadata } from './binder-item.ts';
import type { BinderItem, ItemMetadata } from './binder-item.ts';

/**
 * The metadata that an item holds after a change, or none where the change leaves none. An item that
 * the change leaves as it was keeps its own, as an item read with an empty element does.
 *
 * @param was - The item's metadata before the change.
 * @param now - Its metadata after the change.
 */
export function changedMetadata(
  was: ItemMetadata | undefined,
  now: ItemMetadata,
): ItemMetadata | undefined {
  if (same(now, was ?? emptyMetadata())) {
    return was;
  }
  return same(now, emptyMetadata()) ? undefined : now;
}

/**
 * Sets what a change leaves of an item's metadata. An item that it leaves with none has no
 * `metadata`, as Scrivener writes it.
 *
 * @param item - The item, changed in place.
 * @param now - Its metadata after the change, as an object of its own.
 */
export function setItemMetadata(item: BinderItem, now: ItemMetadata): void {
  const metadata = changedMetadata(item.metadata, now);
  if (metadata === undefined) {
    delete item.metadata;
  } else {
    item.metadata = metadata;
  }
}

/**
 * Sets the value of a custom field on an item, or takes it away given nothing. It does not check
 * that the project has the field, as `setCustomField` does.
 *
 * @param item - The item, changed in place.
 * @param field - The field's ID.
 * @param value - Its value, as the item's metadata stores it.
 */
export function setCustomValue(item: BinderItem, field: string, value: string | undefined): void {
  const metadata = { ...emptyMetadata(), ...item.metadata };
  const { [field]: _was, ...others } = metadata.custom;
  const custom = value === undefined ? others : { ...metadata.custom, [field]: value };
  setItemMetadata(item, { ...metadata, custom });
}
