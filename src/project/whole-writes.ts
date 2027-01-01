/**
 * The safe write of a file, on the file layer of @magicians/filesystem: a temporary file on its
 * volume, synced, then in its place in one step, and its folder synced after. The disk, memory and a
 * browser's own file systems each give the layer's calls.
 */
import type { FileCalls, OpenFile } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { nameBeside } from './beside-project.ts';
import { FolderSyncError } from './folder-sync-error.ts';
import { isProjectFolder } from './project-names.ts';
import { WRITING } from './sitting-files.ts';

/**
 * Opens a file or folder, does what `use` does with it, and waits until what it holds is on the
 * disk itself, not only in the system's memory, before it closes it.
 *
 * @param fileSystem - The file system that holds it.
 * @param at - The file's or folder's path.
 * @param flags - How to open it: `'w'` to write a file anew, `'r'` for a folder.
 * @param use - What to do with it once open, given the file held open. Nothing by default.
 * @throws Error What stopped it, as the system gave it.
 */
export async function syncedAsync(
  fileSystem: FileCalls,
  at: string,
  flags: 'r' | 'w',
  use: (held: OpenFile) => Promise<void> = async () => {},
): Promise<void> {
  const held = await fileSystem.open(at, flags);
  try {
    await use(held);
    await held.sync();
  } finally {
    await held.close();
  }
}

/**
 * Whether the system can sync a folder. Windows can't: it won't open a folder to sync it (EPERM
 * or EISDIR), and NTFS has no folder sync, so an attempt would fail every save. A browser has no
 * `process`, and its file systems sync a folder as they can.
 */
export const foldersSync = () => globalThis.process?.platform !== 'win32';

/**
 * Syncs a folder to the disk, so that the names last put in it last through a power cut. On
 * Windows, which can't sync a folder, it does nothing.
 *
 * @param fileSystem - The file system that holds it.
 * @param folder - The folder's path.
 * @throws Error What stopped it, as the system gave it.
 */
export async function syncFolderAsync(fileSystem: FileCalls, folder: string): Promise<void> {
  if (foldersSync()) {
    await syncedAsync(fileSystem, folder, 'r');
  }
}

/** Says that a file is in place, but the library could not sync its folder after, and why. */
export const folderNotSynced = (file: string, failed: unknown) =>
  new FolderSyncError(
    `${path.basename(file)} is saved in ${path.dirname(file)}, but scriv-tools could not sync its folder to the disk: ${String(Reflect.get(Object(failed), 'message'))}.`,
    { cause: failed },
  );

/**
 * The `.scriv` folder that holds a file, by the file's path.
 *
 * @param file - The file's path.
 * @returns The folder's path, or nothing for a file in no project.
 */
export function projectAround(file: string): string | undefined {
  const folder = path.dirname(file);
  if (isProjectFolder(folder)) {
    return folder;
  }
  return folder === path.dirname(folder) ? undefined : projectAround(folder);
}

/** The most bytes that a name takes, on each disk that the library writes to. */
const LONGEST_NAME = 255;

/**
 * A temporary file beside a file: the file's own name, then `end`. A long name is cut, so that the disk
 * holds the temporary one wherever it holds the file's own.
 *
 * @param file - The file's path.
 * @param end - What the name ends in. It tells apart two files whose names are cut alike.
 * @returns The temporary file's path.
 */
export function temporaryBeside(file: string, end: string): string {
  const name = path.basename(file);
  const encoder = new TextEncoder();
  const room = new Uint8Array(LONGEST_NAME - encoder.encode(end).length);
  const { read } = encoder.encodeInto(name, room);
  return path.join(path.dirname(file), `${name.slice(0, read)}${end}`);
}

/**
 * The temporary file that a write of a file goes to first, by a name of the write's own. It is
 * beside the file, or for a file of a project, beside the project's `.scriv`, on the same volume:
 * nothing of scriv-tools' goes inside a `.scriv`. There its name is the `.scriv` folder's name and
 * the write's own ID, such as `Docs.scriv.<id>.scriv-tools-writing` (see: {@link nameBeside}).
 *
 * @param file - The file's path.
 * @returns The temporary file's path.
 */
export function temporaryFor(file: string): string {
  const own = `${crypto.randomUUID()}${WRITING}`;
  const project = projectAround(file);
  if (project === undefined) {
    return temporaryBeside(file, `.${own}`);
  }
  return path.join(path.dirname(project), nameBeside(project, own));
}

/**
 * Writes a file whole. Its bytes go to a temporary file with a name of the write's own, which the
 * function syncs and then moves into the file's place in one step. It then syncs the folder, so
 * the new name lasts too. A crash, a power cut, a full disk or a failure leaves the file as it
 * was, never half of the new one. A failure removes the temporary file where the system lets it.
 * Each write has a temporary file of its own, so two writes to one file at once each put their
 * bytes in its place whole, one after the other.
 *
 * @param fileSystem - The file system that holds the file.
 * @param file - The file's path. Its folder must be there.
 * @param content - What it holds: bytes, or text, which the function writes as UTF-8.
 * @param temporary - The temporary file's path, on the same volume as the file. By default it is
 *   beside the file, or beside the `.scriv` of the project that holds the file.
 * @throws Error What stopped the write, as the system gave it.
 * @throws {@link FolderSyncError} When the file is in place, but the function could not sync its
 *   folder after.
 */
export async function writeFileWholeAsync(
  fileSystem: FileCalls,
  file: string,
  content: string | Uint8Array,
  temporary = temporaryFor(file),
): Promise<void> {
  try {
    await syncedAsync(fileSystem, temporary, 'w', (held) => held.writeFile(content));
    await fileSystem.rename(temporary, file);
  } catch (failed) {
    // What stopped the write is what to say, even where the temporary file will not go.
    await fileSystem.rm(temporary, { force: true }).catch(() => undefined);
    throw failed;
  }
  await syncFolderAsync(fileSystem, path.dirname(file)).catch((failed: unknown) => {
    throw folderNotSynced(file, failed);
  });
}
