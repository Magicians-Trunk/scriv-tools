/**
 * A project's files in memory, in the promise form of @magicians/filesystem, the file layer that
 * git uses too (`promises`). Below it, the files keep track of what changed, so that it can go
 * back where it came from, and so that a call can take its changes back.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import type { FileOrigin, FoundAs } from './unread-files.ts';
import { HeldFiles, readContent, unreadContent } from './held-files.ts';
import type { FileChanges, FileWrite } from './held-files.ts';
import { MemoryCalls } from './memory-calls.ts';

/** Files held in memory, which keep track of what changed so it can go back where it came from. */
export interface MemoryFiles {
  /**
   * The same files in the promise form of @magicians/filesystem, as the disk and a browser's folder
   * give it. `takeChanges` gives each change through it once, and a checkpoint takes it back.
   *
   * A call that needs a file held by its path alone waits for its first read, from the origin that
   * the files were made with. Calls that need one file at the same time share one read. A first read
   * is no change, and the file keeps its stamp. A read that fails gives the origin's error, and the
   * next call tries again. With no origin, the read fails and names the file.
   *
   * A folder that a removal or a rename leaves empty goes. A file that a call made and then
   * removed or renamed since the last `takeChanges` leaves no removal behind, such as the temporary
   * file of a whole write. The files hold no links.
   */
  promises: FileCalls;
  /**
   * Writes and removes files as one step, in order, as changes to write back. It makes the folders
   * that the files need. It makes every change as the call comes, so no other change to the files,
   * and no look at them, comes between two of them. Where one fails, the files stay as they were.
   *
   * @param changes - Each file's path and what it holds from then on, or `undefined` to remove it. A
   *   removal of a file that is not there does nothing. The files hold these arrays themselves, so
   *   nothing may change what is in them after.
   * @throws Error What stopped one of the changes, such as a file in the place of a folder.
   */
  writeAll(changes: Iterable<FileWrite>): Promise<void>;
  /**
   * Where the files came from, as they were made with it: for files that take the place of these,
   * such as the same project read again. None where nothing reads a file later.
   */
  readonly origin: FileOrigin | undefined;
  /**
   * Every file held with its bytes, by its path, in the order the files came. A file held by its
   * path alone is in `unread`. Each call gives new arrays: to tell whether a file changed, compare
   * its stamp.
   *
   * @returns The files held, as they are now.
   */
  all(): ReadonlyMap<string, Uint8Array>;
  /**
   * Every file held by its path alone, its bytes not read in. It is there, it lists, and a remove
   * takes it away, but `all` leaves it out. Without an origin, a read of it fails.
   *
   * @returns The path of each, as they are now.
   */
  unread(): ReadonlySet<string>;
  /**
   * Whether a file is held by its path alone. It looks at that one file, where `unread` goes through
   * every file.
   *
   * @param file - The file's path.
   * @returns Whether the files hold it, with its bytes not read in.
   */
  isUnread(file: string): boolean;
  /**
   * A stamp for each file held, read in or not, by its path. A file gets a new stamp each time
   * its bytes change, or `takeIn` takes it in, and a stamp once replaced never comes back, except
   * when a checkpoint takes the file back. A first read through `promises`, and a write of the bytes
   * that a file holds already, keep its stamp. So a file with the same stamp holds the same bytes,
   * in a copy of the files too.
   *
   * @returns Each file's path and stamp, as they are now.
   */
  stamps(): ReadonlyMap<string, number>;
  /**
   * Takes a file in as it is where the files came from, such as one another app wrote or removed
   * there, or the bytes of one held by its path alone. The files hold it as it is there, or no
   * longer hold it when it is gone, but it is no change to write back: this drops any change to it
   * not yet taken.
   *
   * @param file - The file's path.
   * @param bytes - What it holds there; `undefined` when it is not there.
   */
  takeIn(file: string, bytes: Uint8Array | undefined): void;
  /**
   * Takes a file in as `takeIn` does, by its path alone. The origin that the files were made with
   * reads it when a call through `promises` first needs it.
   *
   * @param file - The file's path.
   * @param found - Its size and modified time, as a look found them.
   */
  takeInUnread(file: string, found: FoundAs): void;
  /**
   * Each file that is a link out of the folder that the files came from, and that no call changed
   * since. A read of such a file gives what a file elsewhere on the computer holds.
   *
   * @returns The real path that each leads to, by the file's path.
   */
  leavingLinks(): ReadonlyMap<string, string>;
  /**
   * What changed since the last call to this, and starts again from nothing.
   *
   * @returns The files that it wrote and removed since. A file that it wrote and then removed counts only as removed.
   */
  takeChanges(): FileChanges;
  /**
   * Starts to keep what each change from now on replaces, so that the files can go back to how
   * they are now: for a call that may stop part way and run again from the start. Another
   * `checkpoint`, or `takeChanges`, stops it. A first read is no change, so its bytes stay.
   *
   * @returns What takes every file back to how it was, with its bytes, whether the read took it in, and
   *   the change to write back, as though nothing since had changed it. After its first call, or
   *   after a call to `checkpoint` or `takeChanges`, it does nothing.
   */
  checkpoint(): () => void;
  /**
   * A copy of the files as they are now, with no changes yet. A change to either is not in the
   * other. The two share the bytes of each file that neither changed, so one that either reads for
   * the first time is there for both.
   *
   * @returns The copy, with the same origin.
   */
  copy(): MemoryFiles;
  /**
   * The user's home folder, where the program that holds the files has one: a compile reads an image
   * at a path under `~` from it.
   *
   * @returns Its path.
   */
  home?: () => string;
  /**
   * The folder that the relative path of a new picture starts from, where the program that holds the
   * files gives one. With none, an edit finds such a picture only in these files.
   */
  picturesFrom?: string;
}

/**
 * Files in memory, from each file's path and bytes, in a memory file system of their own. A
 * folder is any path that files sit under.
 *
 * @param entries - Each file's path and bytes. None by default. The files hold these arrays
 *   themselves, so nothing may change what is in them after.
 * @param unread - The path of each file there whose bytes the read did not take in, alone or with
 *   its size and modified time as found. None by default. The files hold a path that is in `entries`
 *   too with its bytes.
 * @param origin - Where the files came from, which reads each of those as a call through `promises`
 *   first needs it. None by default.
 * @returns The files, with no changes yet.
 */
export function memoryFiles(
  entries: Iterable<readonly [string, Uint8Array]> = [],
  unread: Iterable<string | readonly [string, FoundAs]> = [],
  origin?: FileOrigin,
): MemoryFiles {
  const read = new Map([...entries].map(([file, bytes]) => [file, readContent(bytes)]));
  const byPath = [...unread]
    .map((each) => (typeof each === 'string' ? ([each] as const) : each))
    .filter(([file]) => !read.has(file))
    .map(([file, found]) => [file, unreadContent(found)] as const);
  return filesOver(new HeldFiles([...read, ...byPath], origin));
}

/** The files that `held` holds. */
function filesOver(held: HeldFiles): MemoryFiles {
  const promises = new MemoryCalls(held);
  return {
    promises,
    writeAll: (changes) => promises.writeAll(changes),
    origin: held.origin,
    all: () =>
      new Map(
        [...held.stamps.keys()]
          .filter((file) => !held.isUnread(file))
          .map((file) => [file, held.read(file)!]),
      ),
    unread: () => held.unread(),
    isUnread: (file) => held.isUnread(file),
    stamps: () => held.stamps,
    takeIn: (file, bytes) => held.takeIn(file, bytes),
    takeInUnread: (file, found) => held.takeInUnread(file, found),
    leavingLinks: () => held.leavingLinks(),
    takeChanges: () => held.takeChanges(),
    checkpoint: () => held.checkpoint(),
    copy: () => filesOver(held.copy()),
  };
}
