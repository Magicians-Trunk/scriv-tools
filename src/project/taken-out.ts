/**
 * The items a save takes out of the binder for good, and the files of theirs Scrivener keeps in
 * `Files/Data/<ID>`. Scrivener moves a deleted item to the Trash and keeps its files there. Only
 * Empty Trash, or a delete of an item in the Trash, discards them.
 */
import * as path from 'pathe';
import { itemFolder, mediaFile, snapshotsFolder } from './item-folders.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { DOCUMENT_FILES } from '../document/document.ts';
import { isThere } from './file-reads.ts';
import type { FileStep } from './file-step.ts';
import { flatten } from './project.ts';
import type { Project } from './project.ts';
import { snapshotFiles, UnreadableSnapshotsError } from './snapshots.ts';

/** The files of an item's own that the library knows of, by name in its folder. */
function knownFiles(item: BinderItem): string[] {
  const documents = ['content', 'notes'].flatMap((part) =>
    DOCUMENT_FILES.map((extension) => `${part}.${extension}`),
  );
  const own = item.metadata?.fileExtension;
  return [...documents, 'synopsis.txt', ...(own ? [mediaFile(own)] : [])];
}

/** What a save removes for the items it takes out of the binder. */
export interface TakenOut {
  /** Each file of theirs that the library knows of and that is there. */
  files: string[];
  /** Their folders in `Files/Data` and `Snapshots`, which go once nothing remains in them. */
  folders: string[];
  /** What the save tells the person: each item whose snapshots stay, and why. */
  warnings: string[];
}

/**
 * The items that the binder as saved has and the project's binder does not, with every item under
 * them: the items a save takes out for good.
 *
 * @param binder - The binder as the save will write it.
 * @param saved - The binder as the project file on disk holds it.
 * @returns Those items, in the saved binder's order.
 */
export function takenOutItems(binder: BinderItem[], saved: BinderItem[]): BinderItem[] {
  const kept = new Set(flatten(binder).map(({ id }) => id));
  return flatten(saved).filter(({ id }) => !kept.has(id));
}

/**
 * What Scrivener keeps for each item a save takes out: the files of its own the library knows of
 * in its folder, and its snapshots. The save reads them before it writes anything. An item whose
 * snapshot index cannot be read keeps its snapshots folder as it is, and the result warns of it.
 * Any other error, such as one the disk gives for a read, stops the save.
 *
 * @param project - The project's folder and files.
 * @param items - The items the save takes out, from {@link takenOutItems}.
 * @returns The files and folders to remove, and a warning for each snapshots folder that stays.
 * @throws Error What the read of a snapshot index throws, other than an index that does not read.
 */
export async function takenOut(
  { dir, files }: Pick<Project, 'dir' | 'files'>,
  items: BinderItem[],
): Promise<TakenOut> {
  const reads = files.promises;
  const result: TakenOut = { files: [], folders: [], warnings: [] };
  for (const item of items) {
    const folder = itemFolder(dir, item.id);
    for (const name of knownFiles(item)) {
      const file = path.join(folder, name);
      if (await isThere(reads, file)) {
        result.files.push(file);
      }
    }
    result.folders.push(folder);
    const snapshots = snapshotsFolder(dir, item.id);
    try {
      result.files.push(...(await snapshotFiles(dir, item.id, reads)));
      result.folders.push(snapshots);
    } catch (unread) {
      if (!(unread instanceof UnreadableSnapshotsError)) {
        throw unread;
      }
      result.warnings.push(
        `The snapshots of the deleted item ${item.id} stay in ${snapshots}, because scriv-tools cannot read their index: ${unread.message}`,
      );
    }
  }
  return result;
}

/**
 * The steps that remove what a save takes out: each file, then each folder once nothing remains in
 * it. A file another app put there stays, and so does its folder.
 *
 * @param taken - What {@link takenOut} found, before the save wrote.
 * @returns A step for each file, then for each folder.
 */
export const takenOutSteps = ({ files, folders }: TakenOut): FileStep[] => [
  ...files.map((file): FileStep => ({ kind: 'remove', file })),
  ...folders.map((folder): FileStep => ({ kind: 'removeFolder', folder })),
];
