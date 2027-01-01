/** The delete of a document's snapshot, with its entries in Scrivener's two indexes. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { NotFoundError } from '../edit/edit-pieces.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { writeXml } from '../xml/xml-write.ts';
import { xmlOf } from '../xml/xml.ts';
import type { FileReads } from './file-reads.ts';
import { textBytes } from './files.ts';
import { snapshotsFolder } from './item-folders.ts';
import { diskCalls } from './local-files.ts';
import { isThere } from './file-reads.ts';
import { OPEN_IN_SCRIVENER, scrivenerLock } from './save.ts';
import { refuseLeavingWrites } from './leaving-link.ts';
import { stepOn } from './save-steps.ts';
import type { SaveResult } from './save-types.ts';
import { readIndex, snapshotFile, snapshotIndexesFile, snapshotsFile } from './snapshots.ts';
import { inLockedTurn } from './turns.ts';
import { refuseUnknown } from './unsupported.ts';

/** What a snapshot's delete did: the files it wrote and removed, and what to tell the person. */
export type SnapshotDeleted = Pick<SaveResult, 'written' | 'removed' | 'warnings'>;

/**
 * Deletes a document's snapshot, as Scrivener's Snapshots inspector does: its RTF file, its entry
 * in the index, and its entry in Scrivener's search index of the snapshots when that has one. The
 * last snapshot takes both indexes with it, and then the item's snapshot folder when it is empty.
 * That leaves the document as it was before its first snapshot. A folder that still holds a file
 * another app put there stays, with that file.
 * The function writes the indexes first and removes the RTF after, so that a delete cut short
 * never leaves an index that names a file that is not there. Scrivener asks first, as nobody can
 * undo a delete. This function does not. It warns of a `user.lock` in the project, and the
 * delete goes ahead. It waits for other work on the project's files as `addSnapshot` does.
 *
 * @param dir - The project's `.scriv` folder.
 * @param id - The item's ID.
 * @param date - The snapshot's date, as its index lists it.
 * @param files - The file system that holds the project, in the promise form of
 *   @magicians/filesystem. The function writes each file whole there. The disk by default.
 * @returns The files written and removed, and the warnings.
 * @throws {@link EditError} When the item has no snapshot of that date: the function writes nothing
 *   then.
 * @throws {@link UnsupportedError} When an index holds what the library does not know, which a
 *   write of it would drop: the function writes nothing then.
 */
export function deleteSnapshot(
  dir: string,
  id: string,
  date: string,
  files: FileCalls = diskCalls,
): Promise<SnapshotDeleted> {
  return inLockedTurn(dir, files, () => deleteNow(dir, id, date, files));
}

/** Deletes a snapshot now: what `deleteSnapshot` does in its turn. */
async function deleteNow(
  dir: string,
  id: string,
  date: string,
  files: FileCalls,
): Promise<SnapshotDeleted> {
  const folder = snapshotsFolder(dir, id);
  await refuseLeavingWrites(files, dir, [path.join(folder, snapshotFile(date)), folder]);
  const index = path.join(folder, 'index.xml');
  const searched = path.join(folder, 'snapshot.indexes');
  const unread = newUnread();
  const snapshots = await readIndex(index, files, unread);
  refuseUnknown(index, unread);
  const kept = snapshots.filter((each) => each.date !== date);
  if (kept.length === snapshots.length) {
    throw new NotFoundError('snapshot', `The item ${id} has no snapshot dated "${date}".`);
  }
  const written = writeXml(snapshotsFile.write({ version: '1.0', snapshots: kept }));
  const contents = new Map([[index, kept.length > 0 ? written : undefined]]);
  if (await isThere(files, searched)) {
    if (kept.length === 0) {
      contents.set(searched, undefined);
    } else {
      const left = await searchedWithout(searched, date, files);
      if (left !== undefined) {
        contents.set(searched, left);
      }
    }
  }
  const result: SnapshotDeleted = { written: [], removed: [], warnings: [] };
  if (await isThere(files, scrivenerLock(dir))) {
    result.warnings.push(OPEN_IN_SCRIVENER);
  }
  contents.set(path.join(folder, snapshotFile(date)), undefined);
  for (const [file, content] of contents) {
    if (content === undefined) {
      await stepOn(files, { kind: 'remove', file });
      result.removed.push(file);
    } else {
      await stepOn(files, { kind: 'write', file, bytes: textBytes(content) });
      result.written.push(file);
    }
  }
  if (kept.length === 0) {
    await stepOn(files, { kind: 'removeFolder', folder });
  }
  return result;
}

/**
 * `snapshot.indexes` as the delete writes it, without the deleted snapshot's entry. `undefined`
 * when it has none, so the delete leaves it as it is.
 */
async function searchedWithout(
  file: string,
  date: string,
  files: FileReads,
): Promise<string | undefined> {
  const unread = newUnread();
  const found = xmlOf(file, await files.readFile(file), snapshotIndexesFile.name, { unread });
  const read = snapshotIndexesFile.read(found, unread);
  refuseUnknown(file, unread);
  const snapshots = read.snapshots.filter((each) => each.date !== date);
  if (snapshots.length === read.snapshots.length) {
    return undefined;
  }
  return writeXml(snapshotIndexesFile.write({ ...read, snapshots }));
}
