/** The files of an item that a copy from another project takes the place of. */
import * as path from 'pathe';
import { copiedFileOf } from './copy-items.ts';
import type { CopiedItems } from './copy-items.ts';
import { isThere } from './file-reads.ts';
import { pathsUnder } from './files.ts';
import type { FileWrite } from './held-files.ts';
import { itemFolder, snapshotsFolder } from './item-folders.ts';
import type { Project } from './project.ts';

/**
 * Removes the files a replaced item had that its copy, under the same ID, does not: in its folder
 * and its snapshots. It reads none of them, removes them as one step, and gives back their paths.
 */
export async function removeStale(
  target: Project,
  copied: CopiedItems,
  copyIds: Map<string, string>,
): Promise<string[]> {
  const reads = target.files.promises;
  const written = new Set(
    copied.files.map(([held]) => {
      const file = copiedFileOf(held)!;
      return path.join(target.dir, file.under(copyIds.get(file.id)!));
    }),
  );
  const stale: string[] = [];
  for (const id of copyIds.values()) {
    for (const folder of [itemFolder(target.dir, id), snapshotsFolder(target.dir, id)]) {
      if (!(await isThere(reads, folder))) {
        continue;
      }
      for (const file of await pathsUnder(reads, folder)) {
        const held = path.join(folder, file);
        if (!written.has(held)) {
          stale.push(held);
        }
      }
    }
  }
  await target.files.writeAll(stale.map((file): FileWrite => [file, undefined]));
  return stale;
}
