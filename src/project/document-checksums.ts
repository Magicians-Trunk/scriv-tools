/**
 * What `Files/Data/docs.checksum` holds when every line is true: the checksum of each document
 * file that the checksums cover, of its bytes on disk.
 */
import * as path from 'pathe';
import type { BinderItem } from '../binder/binder-item.ts';
import { DOCUMENT_PARTS } from '../document/document.ts';
import { bytesIfThere } from './file-reads.ts';
import { documentFile, itemFolder } from './item-folders.ts';
import { flatten } from './project.ts';
import type { Project } from './project.ts';
import { checksumKey, checksumOf } from './search-index.ts';
import type { Checksums } from './search-index.ts';

/** The files that hold an item's text and notes as RTF: its pages. */
export const PAGE_FILES: readonly string[] = DOCUMENT_PARTS.map((part) =>
  documentFile(part, 'rtf'),
);

/** The files of a document that the checksums cover. */
const SUMMED = [...PAGE_FILES, 'synopsis.txt'];

/**
 * The checksums of a project's documents as they are on disk: one for each file of each binder
 * item that the checksums cover. An item with no such file has none. It reads one file after
 * another.
 *
 * @param project - The project, as read.
 * @returns Each checksum by its key, `<lowercase id>/<file>`, in binder order.
 * @throws Error What stopped a read of one of the files, as the files give it.
 *
 * @example
 * ```ts
 * const project = await openProject('Notes.scriv');
 * const files = await readProjectFiles(project.dir, project.files);
 * files.checksums = await documentChecksums(project);
 * await writeProjectFiles(project.dir, files, project.files, project.fileSystem);
 * ```
 */
export async function documentChecksums({ dir, files, binder }: Project): Promise<Checksums> {
  const reads = files.promises;
  const sums: Checksums = new Map();
  for (const { id } of flatten(binder)) {
    for (const name of SUMMED) {
      const bytes = await bytesIfThere(reads, path.join(itemFolder(dir, id), name));
      if (bytes) {
        sums.set(checksumKey(id, name), checksumOf(bytes));
      }
    }
  }
  return sums;
}

/**
 * The bytes a save leaves in one of a document's files: those it writes, `undefined` for a file it
 * removes, or `'kept'` for a file it leaves as it is.
 */
export type SavedBytes = Uint8Array | undefined | 'kept';

/** Which lines of `docs.checksum` a save changes beyond those of the files it writes or removes. */
export interface ChecksumRepairs {
  /** The items that the save takes out of the binder. Their lines go. */
  takenOut: BinderItem[];
  /** Whether each stale line of an item the binder has takes its file's SHA-1, as a merge needs. */
  repair: boolean;
}

/**
 * The document files that a repair of the checksums compares: each one that the checksums have a
 * line for, of an item that the binder has.
 *
 * @param project - The project's folder, and its binder as the save writes it.
 * @param held - The checksums the file holds now.
 * @returns Each file's path, there or not.
 */
export const repairedFiles = (
  { dir, binder }: Pick<Project, 'dir' | 'binder'>,
  held: Checksums,
): string[] =>
  flatten(binder).flatMap(({ id }) =>
    SUMMED.filter((name) => held.has(checksumKey(id, name))).map((name) =>
      path.join(itemFolder(dir, id), name),
    ),
  );

/**
 * The lines of `docs.checksum` that a save changes: one for each file it writes or removes, and
 * each line of an item that it takes out, which goes. With `repair`, each other stale line of an
 * item the binder has changes too: one of a file that the project has takes the file's SHA-1, and
 * one of a file that it does not have goes. The save adds no line for a file it leaves as it is. A
 * line of an item that the binder does not have stays, since another app, such as Scrivener, may
 * have the item. So does a line for a file that the checksums do not cover, such as Scrivener's
 * `content.comments`.
 *
 * @param project - The project's folder, and its binder as the save writes it.
 * @param held - The checksums the file holds now.
 * @param saved - What the save leaves in a file, by its path.
 * @param repairs - The items the save takes out, and whether it repairs the other stale lines.
 * @param current - The bytes of one of {@link repairedFiles} now, `undefined` for one not there. A
 *   save that repairs nothing asks for none.
 * @returns Each checksum to change, by its key: `undefined` takes its line out.
 */
export function savedChecksums(
  { dir, binder }: Pick<Project, 'dir' | 'binder'>,
  held: Checksums,
  saved: (file: string) => SavedBytes,
  { takenOut, repair }: ChecksumRepairs,
  current: (file: string) => Uint8Array | undefined,
): Map<string, string | undefined> {
  const sums = new Map<string, string | undefined>();
  for (const { id } of flatten(binder)) {
    for (const name of SUMMED) {
      const file = path.join(itemFolder(dir, id), name);
      const key = checksumKey(id, name);
      const bytes = saved(file);
      if (bytes !== 'kept') {
        sums.set(key, bytes && checksumOf(bytes));
      } else if (repair && held.has(key)) {
        const now = current(file);
        const sum = now && checksumOf(now);
        if (held.get(key) !== sum) {
          sums.set(key, sum);
        }
      }
    }
  }
  for (const { id } of takenOut) {
    for (const name of SUMMED) {
      const key = checksumKey(id, name);
      if (held.has(key)) {
        sums.set(key, undefined);
      }
    }
  }
  return sums;
}
