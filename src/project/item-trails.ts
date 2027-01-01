/** The binder paths of items, as a list shows them. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentReads } from '../document/document.ts';
import { adaptiveTitleAsync, ancestorsOf, indexBinder } from './project.ts';
import type { Project } from './project.ts';

/** An item as a list shows it. */
export interface ItemTrail {
  /** The item's ID. */
  id: string;
  /** Its ancestors' titles and its own, joined with `/`. */
  trail: string;
  /** Its title, as the binder shows it. */
  title: string;
}

/**
 * Items as a list shows them: each one's ID, its binder path of titles, and its title. It reads no
 * document of an item that has a binder title, and reads that of another item once.
 *
 * @param project - The project, or anything with its binder.
 * @param documents - The project's documents, as promises, for the titles of untitled items.
 * @param items - The items to show.
 * @returns One for each item, in the order given. Its trail joins its ancestors' titles and its
 *   own with `/`.
 */
export async function itemTrails(
  { binder }: Pick<Project, 'binder'>,
  documents: DocumentReads,
  items: readonly BinderItem[],
): Promise<ItemTrail[]> {
  const index = indexBinder(binder);
  /** Each title so far. Many items can be under one with no title, whose document gives it. */
  const known = new Map<BinderItem, string>();
  async function titleOf(item: BinderItem): Promise<string> {
    const title = known.get(item) ?? (await adaptiveTitleAsync(item, documents));
    known.set(item, title);
    return title;
  }
  const trails: ItemTrail[] = [];
  for (const item of items) {
    const titles: string[] = [];
    for (const each of ancestorsOf(index, item)) {
      titles.push(await titleOf(each));
    }
    const title = await titleOf(item);
    trails.push({ id: item.id, trail: [...titles, title].join('/'), title });
  }
  return trails;
}
