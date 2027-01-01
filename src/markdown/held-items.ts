/** The items of a binder, held by what an intake finds one by, so that no look walks the binder. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { BinderPlace } from '../binder/binder-place.ts';
import type { Project } from '../project/project.ts';
import type { Placement } from './section-items.ts';

/** The items of a binder, to find one without a walk. An intake adds those that it puts there. */
export interface HeldItems {
  /** The first item in binder order with each ID. */
  byId: Map<string, BinderItem>;
  /** The first item in binder order with each path in the custom field. */
  byPath: Map<string, BinderItem>;
  /** The item that each one is under. An item at the top has none. */
  parents: Map<BinderItem, BinderItem>;
}

/** Adds an item, with the items under it. One that shares an ID or a path stays after the first. */
export function hold(
  items: HeldItems,
  item: BinderItem,
  parent?: BinderItem,
  field?: string,
): void {
  if (!items.byId.has(item.id)) {
    items.byId.set(item.id, item);
  }
  const held = field === undefined ? undefined : item.metadata?.custom[field];
  if (held !== undefined && !items.byPath.has(held)) {
    items.byPath.set(held, item);
  }
  if (parent) {
    items.parents.set(item, parent);
  }
  for (const child of item.children) {
    hold(items, child, item, field);
  }
}

/** The items of the binder. */
export function heldItems({ binder }: Pick<Project, 'binder'>, field?: string): HeldItems {
  const items: HeldItems = { byId: new Map(), byPath: new Map(), parents: new Map() };
  for (const item of binder) {
    hold(items, item, undefined, field);
  }
  return items;
}

/** Where an item that an intake makes goes in the binder: beside an item, or last under it. */
export function placeFor(
  { binder }: Pick<Project, 'binder'>,
  items: HeldItems,
  placement: Placement,
): BinderPlace {
  if ('parent' in placement) {
    return { parent: placement.parent };
  }
  const { beside, zone } = placement;
  const parent = items.parents.get(beside);
  const index = (parent?.children ?? binder).indexOf(beside);
  return { parent, index: zone === 'after' ? index + 1 : index };
}
