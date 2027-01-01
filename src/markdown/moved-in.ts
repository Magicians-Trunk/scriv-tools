/**
 * The files that moved in a folder that the project already took in: which items keep a file's old
 * path, and the new path that each of them takes, so that the file comes in again to its items.
 */
import { setCustomField } from '../binder/binder-edit.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { comparedFiles } from '../compile/compared-files.ts';
import { namesFile, within } from '../compile/file-paths.ts';
import { movedItems } from '../compile/moved-files.ts';
import { reasonText } from '../compile/reason-text.ts';
import type { FileMove } from '../git/file-likeness.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { flatten } from '../project/project.ts';
import { outsideTrash } from './items-by-path.ts';

/** A file or folder that moved, with the items that keep its old path. Each path is from the folder. */
export interface HeldMove extends FileMove {
  /** The items of the file or folder, in binder order. */
  items: BinderItem[];
}

/** The items of each path that the project holds, by the path, in binder order. */
export type HeldPaths = ReadonlyMap<string, BinderItem[]>;

/** An item, as a line of a report names it. */
const named = ({ id, title }: BinderItem) => `"${title ?? ''}" [${id}]`;

/**
 * The paths that the project holds: items keep the path, or the compile writes the file from them.
 * A path that only items in the Trash keep is none of them.
 *
 * @param model - The project, with its compile format.
 * @param field - The custom field that holds each path.
 */
export async function heldPaths(model: ScrivenerModel, field: string): Promise<HeldPaths> {
  const { files } = await comparedFiles(model, field);
  const written = new Map<string, Set<string>>(
    files.map(({ name, items }) => [name, new Set(items.map(({ id }) => id))]),
  );
  const keeps = (item: BinderItem) => item.metadata?.custom[field];
  const paths = new Set([
    ...written.keys(),
    ...outsideTrash(model.project).flatMap((item) => keeps(item) ?? []),
  ]);
  const all = flatten(model.project.binder);
  return new Map(
    [...paths].map((each) => [
      each,
      all.filter((item) => keeps(item) === each || written.get(each)?.has(item.id)),
    ]),
  );
}

/** The moves of files whose old path the project holds, and whose new one it does not. */
export const heldMoves = (held: HeldPaths, moves: readonly FileMove[]): HeldMove[] =>
  moves.flatMap(({ from, to }) => {
    const items = held.get(from);
    return items === undefined || held.has(to) ? [] : [{ from, to, items }];
  });

/**
 * Gives each item of a moved file the file's new path. It changes the items of the project in
 * memory, all of them or none.
 *
 * @param model - The project.
 * @param field - The custom field that holds each path.
 * @param move - The move, as `heldMoves` gives it.
 * @returns Why the items keep the old path, in words, where one of them can't take the new one.
 */
export async function followMove(
  model: ScrivenerModel,
  field: string,
  { from, to, items }: HeldMove,
): Promise<string | undefined> {
  const ids = items.map(({ id }) => id);
  const values: string[] = [];
  for (const [at, moved] of (await movedItems(model, field, ids, to)).entries()) {
    if ('noMapBack' in moved) {
      const why = moved.noMapBack.map(reasonText).join(' ');
      return `${to}: it is ${from}, which moved, but the item ${named(items[at]!)} can't take the new path. So the file stays out, and its items stay as they are. ${why}`;
    }
    values.push(moved.targetFile);
  }
  for (const [at, item] of items.entries()) {
    setCustomField(model.project, item, field, values[at]);
  }
  return undefined;
}

/** The parts of a path. */
const partsOf = (file: string) => file.split('/');

/**
 * The folder that a file's move takes a folder above it to: the new path, without as many parts as
 * the old path has below the folder.
 */
const folderAfter = (folder: string, { from, to }: FileMove) =>
  partsOf(to)
    .slice(0, partsOf(folder).length - partsOf(from).length)
    .join('/');

/**
 * Gives the item of each folder whose files all moved to one folder that folder's path, so that a
 * new file there goes under it. A folder whose files did not all go to one folder keeps its path,
 * and so does one whose files went to the top folder, or to a folder that an item keeps. It changes
 * the items of the project in memory.
 *
 * @param model - The project.
 * @param field - The custom field that holds each path.
 * @param held - The paths that the project held before the files moved.
 * @param followed - The files that moved, whose items took their new paths.
 * @returns Each folder that moved.
 */
export function followFolders(
  { project }: ScrivenerModel,
  field: string,
  held: HeldPaths,
  followed: readonly HeldMove[],
): HeldMove[] {
  const moves = new Map(followed.map((move) => [move.from, move]));
  const files = [...held.keys()].filter(namesFile);
  // The TargetFile of an item that the compile writes can name a folder too. It moved with its file.
  const inFiles = new Set(files.flatMap((file) => held.get(file)!));
  const taken = new Set(held.keys());
  const folders: HeldMove[] = [];
  for (const [folder, keeping] of held) {
    const items = keeping.filter((item) => !inFiles.has(item));
    const inside = files.filter((file) => within(file, folder));
    if (namesFile(folder) || items.length === 0 || inside.length === 0) {
      continue;
    }
    const after = new Set(
      inside.map((file) => {
        const move = moves.get(file);
        return move === undefined ? folder : folderAfter(folder, move);
      }),
    );
    const [to] = after;
    if (after.size > 1 || !to || taken.has(to)) {
      continue;
    }
    taken.add(to);
    for (const item of items) {
      setCustomField(project, item, field, to);
    }
    folders.push({ from: folder, to, items });
  }
  return folders;
}

/** What an ingest says of a file or folder that moved, whose items took its new path. */
export const movedLine = ({ from, to, items }: HeldMove) =>
  `${to}: it is ${from}, which moved. Its items take the new path: ${items.map(named).join(', ')}.`;
