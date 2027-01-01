/** The disk, and the machine's name, where Node runs the library. */
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { disk } from '@magicians/filesystem/disk';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { folderNotSynced, foldersSync, temporaryFor } from './whole-writes.ts';

/**
 * Opens a file or folder, does what `use` does with it, and waits until what it holds is on the
 * disk itself, not only in the system's memory, before it closes it. A folder goes through
 * {@link syncFolder}, which knows the systems that can't sync one.
 *
 * @param at - The file's or folder's path.
 * @param flags - How to open it, as `fs.openSync` takes them: `'w'` to write a file anew, `'r'`
 *   for a folder.
 * @param use - What to do with it once open, given its descriptor. Nothing by default.
 * @throws Error What stopped it, as the system gave it.
 */
export function synced(at: string, flags: string, use: (open: number) => void = () => {}): void {
  const open = fs.openSync(at, flags);
  try {
    use(open);
    fs.fsyncSync(open);
  } finally {
    fs.closeSync(open);
  }
}

/**
 * Syncs a folder to the disk, so that the names last put in it last through a power cut. On
 * Windows, which can't sync a folder, it does nothing.
 *
 * @param folder - The folder's path.
 * @throws Error What stopped it, as the system gave it.
 */
export function syncFolder(folder: string): void {
  if (foldersSync()) {
    synced(folder, 'r');
  }
}

/**
 * Writes a file whole. Its bytes go to a temporary file with a name of the write's own, which the
 * function syncs to the disk and then moves into the file's place in one step. It then syncs the folder, so the new
 * name lasts too. A crash, a power cut, a full disk or a failure leaves the file as it was, never
 * half of the new one. A failure leaves no temporary file.
 *
 * @param file - The file's path. Its folder must be there.
 * @param content - What it holds: bytes, or text, which the function writes as UTF-8.
 * @param temporary - The temporary file's path, on the same volume as the file. By default it is
 *   beside the file, or beside the `.scriv` of the project that holds the file.
 * @throws Error What stopped the write, as the system gave it.
 * @throws {@link FolderSyncError} When the file is in place, but the function could not sync its
 *   folder to the disk after.
 */
export function writeFileWhole(
  file: string,
  content: string | Uint8Array,
  temporary = temporaryFor(file),
): void {
  try {
    synced(temporary, 'w', (open) => fs.writeFileSync(open, content));
    fs.renameSync(temporary, file);
  } catch (failed) {
    fs.rmSync(temporary, { force: true });
    throw failed;
  }
  try {
    syncFolder(path.dirname(file));
  } catch (failed) {
    throw folderNotSynced(file, failed);
  }
}

/**
 * One of this Mac's names, as `scutil --get` reads it. The function keeps scutil's own words of
 * why it failed from the terminal: what calls it says it plainly.
 *
 * @param name - Which name: `LocalHostName` or `ComputerName`.
 * @throws Error When the Mac has none set, or the function can't run scutil.
 */
const macName = (name: string): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile('/usr/sbin/scutil', ['--get', name], { encoding: 'utf8' }, (failed, written) => {
      if (failed) {
        reject(failed);
      } else {
        resolve(written.trim());
      }
    });
  });

/**
 * The name Scrivener gives the machine, read anew from the system named, as
 * {@link machineDevice} reads it once. Not part of the package's API.
 *
 * @param platform - The system the library runs on.
 * @throws Error On a Mac where the function can read neither the local hostname nor the computer
 *   name.
 */
export async function readMachineDevice(platform: string): Promise<string> {
  if (platform !== 'darwin') {
    return os.hostname();
  }
  try {
    return await macName('LocalHostName');
  } catch {
    try {
      return await macName('ComputerName');
    } catch (failed) {
      throw new Error(
        "scriv-tools could not read this Mac's local hostname, the name Scrivener gives the machine in a project it saves. Set one in System Settings ▸ General ▸ Sharing, under Local hostname, and try again.",
        { cause: failed },
      );
    }
  }
}

/** The machine's name, once read in this run. */
let device: Promise<string> | undefined;

/** Forgets a read of the machine's name that failed, so that the next call reads it again. */
function forgetDevice(failed: unknown): never {
  device = undefined;
  throw failed;
}

/**
 * The name Scrivener gives this machine in a project file it saves, which a new project made here
 * names. On a Mac it is the local hostname, as Sharing in System Settings shows it without
 * `.local`: Scrivener reads it by `SCDynamicStoreCopyLocalHostName`, not the host's network name.
 * A Mac with no local hostname gives its computer name, which is still its own name. On another
 * system it is the host's name. The function reads it once in a run, and does not hold up the
 * process. When a read fails, the next call reads it again.
 *
 * @throws Error On a Mac where the function can read neither the local hostname nor the computer
 *   name. The error says where to set the local hostname.
 */
export function machineDevice(): Promise<string> {
  device ??= readMachineDevice(process.platform).catch(forgetDevice);
  return device;
}

/**
 * The disk, in the promise form of @magicians/filesystem: where a project opens from by default.
 * A browser build takes the stand-in of `local-files-browser.ts` in its place, which refuses each
 * call, so the library's defaults bring no disk into a browser.
 */
export const diskCalls: FileCalls = disk;
