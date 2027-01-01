/**
 * The items Scrivener's "Move To" and "Append Selection to Document" menus put first, kept in
 * `Settings/favorites.xml`: each menu's items used last, and how often the person used each.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { textBytes } from './files.ts';
import type { FileReads } from './file-reads.ts';
import { isThere } from './file-reads.ts';
import { favoritesFile } from './project-settings.ts';
import { stepOn } from './save-steps.ts';
import { inLockedTurn } from './turns.ts';
import { refuseUnknown } from './unsupported.ts';
import { dateStamp, stampTime } from '../xml/dates.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import type { Codec, Unread } from '../xml/xml-codec.ts';
import { xmlOf } from '../xml/xml.ts';

/** A menu with favourites of its own. */
export type FavouritesMenu = 'moveTo' | 'append';

/** An item a menu offers first, and how many times the person used it. */
export interface Favourite {
  /** The item's binder ID. */
  id: string;
  /** How many times the person used it. */
  used: number;
}

/** What the file holds. */
type Held = typeof favoritesFile extends Codec<infer T> ? T : never;

/** Where a project keeps its favourites. */
const FAVORITES = 'Settings/favorites.xml';

/** What the file holds, with what it holds that its model does not. */
async function readFile(
  dir: string,
  store: FileReads,
): Promise<{ file: string; unread: Unread; held: Held }> {
  const file = path.join(dir, FAVORITES);
  const unread = newUnread();
  if (!(await isThere(store, file))) {
    return { file, unread, held: { version: '1.0', moveTo: undefined, append: undefined } };
  }
  const root = xmlOf(file, await store.readFile(file), favoritesFile.name, {
    order: favoritesFile.ordered,
    unread,
  });
  return { file, unread, held: favoritesFile.read(root, unread) };
}

/**
 * The items a menu offers first, the most used first, and of those used as often, the one used
 * last.
 *
 * @param dir - The project's `.scriv` folder.
 * @param store - The file system that holds the project, in the promise form of
 *   @magicians/filesystem, such as a project's `files.promises`.
 * @param menu - Which menu's favourites.
 * @returns Each item, by its binder ID, with how many times the person used it, or none when the
 *   project has no favourites.
 */
export async function readFavourites(
  dir: string,
  store: FileReads,
  menu: FavouritesMenu,
): Promise<Favourite[]> {
  const { held } = await readFile(dir, store);
  return (held[menu]?.popular ?? []).map(({ item, used }) => ({ id: item, used: used ?? 1 }));
}

/**
 * Notes that the person used a menu on an item, as Scrivener does: it is the item used last, and
 * used once more. The function writes nothing when the file holds what its model does not know. It
 * waits for a save of the project under way, and for another call's change to the project's files,
 * so that neither writes over the other.
 *
 * @param dir - The project's `.scriv` folder.
 * @param store - The file system that holds the project, in the promise form of
 *   @magicians/filesystem. The function writes the file whole there.
 * @param menu - Which menu the person used.
 * @param id - The item's binder ID.
 * @param now - When the person used it.
 * @throws {@link UnsupportedError} When the file holds what its model does not know.
 */
export function useFavourite(
  dir: string,
  store: FileCalls,
  menu: FavouritesMenu,
  id: string,
  now = new Date(),
): Promise<void> {
  return inLockedTurn(dir, store, () => countUse(dir, store, menu, id, now));
}

/** Counts one more use of a menu on an item, and writes the file. */
async function countUse(
  dir: string,
  store: FileCalls,
  menu: FavouritesMenu,
  id: string,
  now: Date,
): Promise<void> {
  const { file, unread, held } = await readFile(dir, store);
  refuseUnknown(FAVORITES, unread);
  const date = dateStamp(now);
  const { recent = [], popular = [] } = held[menu] ?? {};
  // An item with no count counts as used once, as `readFavourites` reads it.
  const counted = popular.map((each) => ({ ...each, used: each.used ?? 1 }));
  const was = counted.find(({ item }) => item === id);
  const used = { used: (was?.used ?? 0) + 1, date, item: id };
  const others = counted.filter((each) => each !== was);
  held[menu] = {
    recent: [{ used: undefined, date, item: id }, ...recent.filter(({ item }) => item !== id)],
    popular: [used, ...others].toSorted(
      (one, other) => other.used - one.used || stampTime(other.date) - stampTime(one.date),
    ),
  };
  const bytes = textBytes(writeXml(favoritesFile.write(held)));
  await stepOn(store, { kind: 'write', file, bytes });
}
