/**
 * One write of the many that a compile to files makes. A file that the system refuses stops no other:
 * the caller writes the rest, and names it at the end. A project's own files are no such writes: a save
 * of a `.scriv` lands whole, or not at all (see: `writeBatch`).
 */
import { FolderSyncError } from './folder-sync-error.ts';

/** A file that the system refused to write. */
export interface RefusedWrite {
  /** The file, by the path that the caller gave. */
  file: string;
  /** What stopped the write: the system's error, or one with it as its cause. */
  failed: unknown;
}

/** An error, then each cause under it. */
function withCauses(failed: unknown): unknown[] {
  return failed === undefined ? [] : [failed, ...withCauses(Reflect.get(Object(failed), 'cause'))];
}

/**
 * Writes one file of many, and keeps what the system refused in place of a stop.
 *
 * @param file - The file's path, as the caller names it.
 * @param write - Writes the file.
 * @param refused - Takes the refusal, which the caller tells of once each other file is written.
 * @returns Whether the file is in its place. One whose folder alone did not sync is, and is refused too.
 * @throws Error What stopped the write, where it is no error of the system.
 */
export async function writtenOrRefused(
  file: string,
  write: () => Promise<void>,
  refused: RefusedWrite[],
): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (failed) {
    const errors = withCauses(failed);
    if (!errors.some((each) => typeof Reflect.get(Object(each), 'code') === 'string')) {
      throw failed;
    }
    refused.push({ file, failed });
    return errors.some((each) => each instanceof FolderSyncError);
  }
}
