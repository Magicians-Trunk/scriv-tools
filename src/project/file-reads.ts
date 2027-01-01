/** The reads of the file layer's promise form that the library's calls make, over any files. */
import type { FileStats } from '@magicians/filesystem/file-calls';

/**
 * The reads of a file system that a read of a project makes: its project file, its documents, its
 * snapshots, its compile formats and the rest. The promise form of @magicians/filesystem has each of
 * them.
 */
export interface FileReads {
  /**
   * A file's bytes.
   *
   * @param file - Its path.
   * @returns Its bytes.
   */
  readFile(file: string): Promise<Uint8Array>;
  /**
   * The names in a folder.
   *
   * @param folder - The folder's path.
   * @returns The name of each file and folder in it, without the folder's path.
   */
  readdir(folder: string): Promise<string[]>;
  /**
   * What the system keeps of a file or folder. It rejects with the code `ENOENT` where nothing is
   * there.
   *
   * @param file - Its path.
   * @returns Whether it is a folder.
   */
  stat(file: string): Promise<Pick<FileStats, 'isDirectory'>>;
}

/** Whether a read stopped because nothing is at the path, as the system says it. */
export const notThere = (failed: unknown) => Reflect.get(Object(failed), 'code') === 'ENOENT';

/** Whether a file or folder is at a path of a file system. Any failure but none there throws. */
export const isThere = (fileSystem: Pick<FileReads, 'stat'>, at: string): Promise<boolean> =>
  fileSystem.stat(at).then(
    () => true,
    (failed: unknown) => (notThere(failed) ? false : Promise.reject(failed)),
  );

/** Whether a folder is at a path of a file system. Any failure but none there throws. */
export const isFolderThere = (fileSystem: Pick<FileReads, 'stat'>, at: string): Promise<boolean> =>
  fileSystem.stat(at).then(
    (found) => found.isDirectory(),
    (failed: unknown) => (notThere(failed) ? false : Promise.reject(failed)),
  );

/**
 * A file's bytes, or none where no file is at the path.
 *
 * @param reads - The file system that may hold it.
 * @param file - Its path.
 * @returns Its bytes, or `undefined` where nothing is there.
 * @throws Error When the read fails, as the file system gives it.
 */
export const bytesIfThere = async (
  reads: FileReads,
  file: string,
): Promise<Uint8Array | undefined> =>
  (await isThere(reads, file)) ? await reads.readFile(file) : undefined;
