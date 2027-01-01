/** Where items go in the binder: places beside and under items, new ones, moves and the Trash. */
import { newBinderItem } from './binder-item.ts';
import type { BinderItem, BinderNode } from './binder-item.ts';
import { ItemRefusedError } from './item-refused.ts';
import { EditError, NotFoundError } from '../edit/edit-pieces.ts';
import { flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';
/**
 * Where an item goes: under `parent`, or at the binder's root level beside the Draft, at `index`
 * there or last. Last at the root level is just before the Trash, where Scrivener puts the
 * folders a collection makes, and nothing goes after the Trash.
 */
export interface BinderPlace {
  /** The item it goes under. None for the root level. */
  parent?: BinderItem | undefined;
  /** Its place among the items there, from 0. Last if left out. */
  index?: number | undefined;
}

/** A project as the binder's edits read it: only its binder. */
export type Binder = Pick<Project, 'binder' | 'newFrom'>;

/** Where an item goes beside another. */
export type BinderZone = 'before' | 'after' | 'into';

const parentOf = <T extends BinderNode<T>>(binder: T[], item: T) =>
  flatten(binder).find(({ children }) => children.includes(item));

/** The item a zone of `target` puts things under: none beside what sits at the root level. */
const parentAt = <T extends BinderNode<T>>(binder: T[], target: T, zone: BinderZone) =>
  zone === 'into' ? target : parentOf(binder, target);

/**
 * The place beside or under an item, with `moving` first taken out of the count. Beside an
 * item at the root level is a place at the root level.
 *
 * @param project - The project whose binder holds the target.
 * @param target - The item to place beside or under.
 * @param zone - `before` or `after` the target, among its siblings, or `into` it, last.
 * @param moving - An item about to move there, not counted among the siblings.
 * @returns The place, for `moveItem` or `addItem`.
 *
 * @example
 * ```ts
 * moveItem(project, item, placeAt(project, target, 'after', item));
 * ```
 */
export function placeAt(
  project: Binder,
  target: BinderItem,
  zone: BinderZone,
  moving?: BinderItem,
): BinderPlace {
  const parent = parentAt(project.binder, target, zone);
  if (zone === 'into') {
    return { parent };
  }
  const siblings = (parent?.children ?? project.binder).filter((child) => child !== moving);
  const index = siblings.indexOf(target) + (zone === 'after' ? 1 : 0);
  return parent ? { parent, index } : { index };
}

/** How many items at the root level there are before the Trash: all of them, with no Trash. */
function beforeTrash<T extends BinderNode<T>>(binder: T[]) {
  const trash = binder.findIndex(({ type }) => type === 'TrashFolder');
  return trash < 0 ? binder.length : trash;
}

/**
 * The items a place is among, and where among them. It stops on a place that is not there: past the
 * end of the children, or after the Trash.
 */
function slotOf(project: Binder, { parent, index }: BinderPlace) {
  const siblings = parent?.children ?? project.binder;
  const end = parent ? siblings.length : beforeTrash(siblings);
  const at = index ?? end;
  if (at >= 0 && at <= end) {
    return { siblings, at };
  }
  throw parent
    ? new ItemRefusedError(parent, `has no place ${at} among its items.`)
    : new EditError(`The binder has no place ${at} at its root level.`);
}

/**
 * Adds a new text or folder at a place, and gives it back.
 *
 * @param project - The project whose binder it goes in.
 * @param type - `Text` or `Folder`.
 * @param title - Its title. None if left out.
 * @param where - Where it goes.
 * @param now - Its creation time, for its dates.
 * @returns The new item, already in the binder.
 * @throws {@link EditError} When the place's index is past the end of its parent's children, or
 *   after the Trash.
 */
export function addItem(
  project: Binder,
  type: 'Text' | 'Folder',
  title: string | undefined,
  where: BinderPlace,
  now = project.newFrom?.now ?? new Date(),
): BinderItem {
  const slot = slotOf(project, where);
  const item = newBinderItem(type, title, now, project.newFrom);
  slot.siblings.splice(slot.at, 0, item);
  return item;
}

/**
 * Puts items in the binder at a place, in their order, each with the items under it.
 *
 * @param project - The project whose binder they go in.
 * @param items - The items, in no binder yet.
 * @param where - Where they go.
 * @throws {@link EditError} When the place's index is past the end of its parent's children, or
 *   after the Trash. The binder then stays as it was.
 */
export function placeItems(project: Binder, items: BinderItem[], where: BinderPlace): void {
  const slot = slotOf(project, where);
  slot.siblings.splice(slot.at, 0, ...items);
}

/**
 * Adds a new text or folder at the top of the binder, above the Draft, and gives it back.
 *
 * @param project - The project whose binder it goes in.
 * @param type - `Text` or `Folder`.
 * @param title - Its title.
 * @param now - Its creation time, for its dates.
 * @returns The new item, first in the binder.
 */
export function addTopItem(
  project: Binder,
  type: 'Text' | 'Folder',
  title: string,
  now = project.newFrom?.now ?? new Date(),
): BinderItem {
  const item = newBinderItem(type, title, now, project.newFrom);
  project.binder.unshift(item);
  return item;
}

/** The list an item is in: its parent's, or the binder's for what sits at the top beside the Draft. */
function siblingsOf<T extends BinderNode<T>>(binder: T[], item: T): T[] | undefined {
  const parent = parentOf(binder, item);
  if (parent) {
    return parent.children;
  }
  return item.type === 'Text' || item.type === 'Folder' ? binder : undefined;
}

/**
 * Why an item cannot go under a parent, or to the root level, as a refusal says it after the
 * item's title: never inside itself, and the binder's folders stay.
 */
function moveRefused<T extends BinderNode<T>>(
  binder: T[],
  item: T,
  parent: T | undefined,
): string | undefined {
  if (parent && flatten([item]).includes(parent)) {
    return 'cannot move inside itself.';
  }
  return siblingsOf(binder, item) ? undefined : 'cannot move.';
}

/**
 * Whether a drop can put an item beside or under another, in the binder or its structure. It
 * cannot go on itself or inside itself, after the Trash, or anywhere if it is one of the binder's
 * own folders.
 *
 * @param binder - The binder, or a structure shaped like it.
 * @param item - The item to drop.
 * @param target - The item to drop it on.
 * @param zone - `before` or `after` the target, or `into` it.
 * @returns Whether `moveItem` would take it there.
 */
export function canDrop<T extends BinderNode<T>>(
  binder: T[],
  item: T,
  target: T,
  zone: BinderZone,
): boolean {
  const parent = parentAt(binder, target, zone);
  const afterTrash = target.type === 'TrashFolder' && zone === 'after';
  return target !== item && !afterTrash && !moveRefused(binder, item, parent);
}

/**
 * Moves an item, with the items under it, to a place that is not inside it.
 *
 * @param project - The project whose binder holds the item.
 * @param item - The item to move.
 * @param where - Where it goes.
 * @throws {@link EditError} When the place is inside the item or not there, or the item is one of
 *   the binder's own folders. The item then stays where it was.
 */
export function moveItem(project: Binder, item: BinderItem, where: BinderPlace): void {
  const refused = moveRefused(project.binder, item, where.parent);
  if (refused !== undefined) {
    throw new ItemRefusedError(item, refused);
  }
  const siblings = siblingsOf(project.binder, item)!;
  const from = siblings.indexOf(item);
  siblings.splice(from, 1);
  try {
    const slot = slotOf(project, where);
    slot.siblings.splice(slot.at, 0, item);
  } catch (error) {
    siblings.splice(from, 0, item);
    throw error;
  }
}

/**
 * Moves an item to the project's Trash, as Scrivener does: it stays there until someone empties it.
 *
 * @param project - The project whose binder holds the item.
 * @param item - The item to trash.
 * @throws {@link EditError} When the project has no Trash folder, the item is in the Trash
 *   already, or the item cannot move.
 */
export function trashItem(project: Binder, item: BinderItem): void {
  const trash = trashOf(project);
  if (flatten(trash.children).includes(item)) {
    throw new ItemRefusedError(item, 'is in the Trash already.');
  }
  moveItem(project, item, { parent: trash });
}

/**
 * The project's Trash folder.
 *
 * @param project - The project whose binder holds it.
 * @returns The Trash folder.
 * @throws {@link NotFoundError} When the project has no Trash folder.
 */
export function trashOf(project: Binder): BinderItem {
  const trash = project.binder.find(({ type }) => type === 'TrashFolder');
  if (!trash) {
    throw new NotFoundError('Trash folder', 'The project has no Trash folder.');
  }
  return trash;
}

/** A project as a delete from the Trash reads it: its binder, and its Templates folder. */
export type TrashedFrom = Pick<Project, 'binder' | 'templateFolderId'>;

/** Lets go of the Templates folder after a delete takes it, so the project names none. */
function forgetTemplates(project: TrashedFrom, gone: BinderItem[]): void {
  if (flatten(gone).some(({ id }) => id === project.templateFolderId)) {
    delete project.templateFolderId;
  }
}

/**
 * Deletes an item in the Trash for good, with the items under it, as Scrivener's Edit > Delete
 * does there. The save then removes the files it kept for them.
 *
 * @param project - The project whose Trash holds the item.
 * @param item - The item to delete.
 * @throws {@link EditError} When the project has no Trash folder, or the item is not in it.
 */
export function deleteItem(project: TrashedFrom, item: BinderItem): void {
  const trash = trashOf(project);
  if (!flatten(trash.children).includes(item)) {
    throw new ItemRefusedError(
      item,
      'is not in the Trash. A delete takes only an item in the Trash, so move it there first.',
    );
  }
  const siblings = siblingsOf(project.binder, item)!;
  siblings.splice(siblings.indexOf(item), 1);
  forgetTemplates(project, [item]);
}

/**
 * Empties the Trash, as Scrivener's Project > Empty Trash does: it deletes every item in it for
 * good. The save then removes the files it kept for them.
 *
 * @param project - The project whose Trash to empty.
 * @throws {@link EditError} When the project has no Trash folder.
 */
export function emptyTrash(project: TrashedFrom): void {
  forgetTemplates(project, trashOf(project).children.splice(0));
}
