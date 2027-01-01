/** A file system in memory, in the promise form of @magicians/filesystem, for the tests. */
import * as path from 'pathe';
import { memoryFileSystem } from '@magicians/filesystem/memory';
import type { FileCalls } from '@magicians/filesystem/file-calls';

/**
 * A file system in memory that holds these files, with the folders they are in.
 *
 * @param files - Each file's full path and bytes.
 * @returns The file system's calls.
 */
export async function heldCalls(
  files: Iterable<readonly [string, Uint8Array]>,
): Promise<FileCalls> {
  const calls = memoryFileSystem().promises;
  for (const [file, bytes] of files) {
    await calls.mkdir(path.dirname(file), { recursive: true });
    await calls.writeFile(file, bytes);
  }
  return calls;
}

/**
 * The bytes of a file in a file system in memory.
 *
 * @param calls - The file system.
 * @param file - The file's full path.
 * @returns Its bytes.
 */
export const bytesIn = async (calls: FileCalls, file: string): Promise<Uint8Array> =>
  new Uint8Array(await calls.readFile(file));

/** `base`, with the members that `over` gives in place of its own. */
export const withOwn = <T extends object>(base: T, over: Partial<T>): T =>
  new Proxy(base, { get: (target, key) => Reflect.get(key in over ? over : target, key) });
