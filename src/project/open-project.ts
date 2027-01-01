/** The open of a project from a file system, whose files come into memory as calls need them. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import type { FileOrigin, FoundAs } from './unread-files.ts';
import { isThere, notThere } from './file-reads.ts';
import { isOutside } from './files.ts';
import { diskCalls } from './local-files.ts';
import { memoryFiles } from './memory-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { ProjectNotFoundError } from './project-path.ts';

/** How many files a listing looks at at once, well under a system's limit of open files. */
export const FILES_AT_ONCE = 64;

/** What a listing found that is no folder, and whether it is a link. */
interface Listed {
  file: string;
  isLink: boolean;
}

/**
 * Adds every file under a folder of a file system to `found`, one at a time, so that a folder of any
 * number of files fits.
 */
async function addFilesIn(fileSystem: FileCalls, folder: string, found: Listed[]): Promise<void> {
  for (const entry of await fileSystem.readdir(folder, { withFileTypes: true })) {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      await addFilesIn(fileSystem, full, found);
    } else {
      found.push({ file: full, isLink: !entry.isFile() });
    }
  }
}

/** Every file under a folder of a file system. */
async function listedIn(fileSystem: FileCalls, folder: string): Promise<Listed[]> {
  const found: Listed[] = [];
  await addFilesIn(fileSystem, folder, found);
  return found;
}

/** The path of every file under a folder of a file system. */
export const pathsIn = async (fileSystem: FileCalls, folder: string): Promise<string[]> =>
  (await listedIn(fileSystem, folder)).map(({ file }) => file);

/** A file's size and modified time now. */
async function foundAs(fileSystem: FileCalls, file: string): Promise<FoundAs> {
  const { size, mtimeMs } = await fileSystem.stat(file);
  return { size, mtimeMs };
}

/** What a look finds of a listed file, and where it leads if it is a link out of the real folder. */
async function foundOf(
  fileSystem: FileCalls,
  { file, isLink }: Listed,
  real: string,
): Promise<FoundAs> {
  const found = await foundAs(fileSystem, file);
  if (!isLink) {
    return found;
  }
  const to = await fileSystem.realpath(file);
  return isOutside(real, to) ? { ...found, leadsTo: to } : found;
}

/** The listed files without each link to a file that is not there. */
async function leadingSomewhere(fileSystem: FileCalls, listed: Listed[]): Promise<Listed[]> {
  const there: Listed[] = [];
  for (const each of listed) {
    if (!each.isLink || (await isThere(fileSystem, each.file))) {
      there.push(each);
    }
  }
  return there;
}

/**
 * Every file under a folder of a file system, with its size and modified time, by its full path. It
 * reads no file. The function looks at {@link FILES_AT_ONCE} files at a time.
 *
 * @param fileSystem - The file system.
 * @param folder - The folder.
 * @param passesBroken - Whether it passes over a link to a file that is not there, which stops the
 *   listing otherwise.
 * @returns Each file's path, its size and modified time, and where a link out of the folder leads.
 */
export async function filesFoundIn(
  fileSystem: FileCalls,
  folder: string,
  passesBroken = false,
): Promise<(readonly [string, FoundAs])[]> {
  const all = await listedIn(fileSystem, folder);
  const listed = passesBroken ? await leadingSomewhere(fileSystem, all) : all;
  const real = await fileSystem.realpath(folder);
  const found: (readonly [string, FoundAs])[] = [];
  for (let at = 0; at < listed.length; at += FILES_AT_ONCE) {
    const some = listed.slice(at, at + FILES_AT_ONCE);
    found.push(
      ...(await Promise.all(
        some.map(async (each) => [each.file, await foundOf(fileSystem, each, real)] as const),
      )),
    );
  }
  return found;
}

/** A file's bytes, then its size and modified time once the read ends. */
const readThenLook = async (fileSystem: FileCalls, file: string) => ({
  bytes: await fileSystem.readFile(file),
  now: await foundAs(fileSystem, file),
});

/**
 * A file system as the origin of files in memory: it reads each file as a call first needs it. The
 * look comes after the read, so a change before the read or during it shows. Each error names the
 * file. It never has the code of a file that is not there, since the project has the file.
 *
 * @param fileSystem - The file system that the files came from.
 * @returns The origin.
 */
export const originOn = (fileSystem: FileCalls): FileOrigin => ({
  async read(file, found) {
    const { bytes, now } = await readThenLook(fileSystem, file).catch((failed: Error) => {
      throw new Error(`scriv-tools could not read ${file}: ${failed.message}`, { cause: failed });
    });
    if (found && (now.size !== found.size || now.mtimeMs !== found.mtimeMs)) {
      throw new Error(
        `${file} changed after scriv-tools opened the project. Open the project again to read it.`,
      );
    }
    return bytes;
  },
});

/**
 * The folder that holds all of a project: the `.scriv` folder that a path names, or the
 * folder around a `.scrivx` file.
 *
 * @param resolved - The path, resolved.
 * @param fileSystem - The file system that holds it.
 * @returns The folder.
 * @throws {@link ProjectNotFoundError} When nothing is at the path.
 */
export async function wholeFolder(resolved: string, fileSystem: FileCalls): Promise<string> {
  const found = await fileSystem.stat(resolved).catch((failed: unknown) => {
    if (notThere(failed)) {
      throw new ProjectNotFoundError(`Project not found: ${resolved}`, { cause: failed });
    }
    throw failed;
  });
  return found.isDirectory() ? resolved : path.dirname(resolved);
}

/**
 * Opens a project from a file system, with its files in memory (`openInMemory`). It reads the
 * project's `.scrivx`, its styles, its compile settings, and the list of the files of its `.scriv`
 * folder. The project reads each other file
 * from the file system when a call first needs it, and then keeps it in memory. A save writes the
 * project back to the file system it came from.
 *
 * A read that fails names its file, and the next call that needs the file reads again. A file whose
 * size or modified time changed after the open does not read: open the project again.
 *
 * @param input - The `.scrivx` file or the `.scriv` folder, resolved from the working folder.
 * @param fileSystem - The file system to read the project from, in the promise form of
 *   @magicians/filesystem. The disk by default. An edit reads a new picture outside the project from
 *   it too.
 * @param options - Whether an edit stops on a new picture outside the project, in place of the read.
 * @returns The project, its files in memory, and the file system it came from.
 * @throws {@link ProjectNotFoundError} When the path is not there.
 * @throws Error As `openInMemory` throws, and what stopped a read, as the file system gave it.
 *
 * @example
 * ```ts
 * const project = await openProject('Novel.scriv');
 * const documents = projectDocuments(project.dir, project.files);
 * ```
 */
export async function openProject(
  input: string,
  fileSystem: FileCalls = diskCalls,
  { refusesOutsideFiles }: { refusesOutsideFiles?: boolean | undefined } = {},
): Promise<ReadProject> {
  const resolved = path.resolve(input);
  const folder = await wholeFolder(resolved, fileSystem);
  const outside = { reads: fileSystem, isRefused: refusesOutsideFiles, taken: new Set<string>() };
  const origin = { ...originOn(fileSystem), outside };
  const files = memoryFiles([], await filesFoundIn(fileSystem, folder), origin);
  // A folder that holds no file is there too, so the open says what it lacks.
  await files.promises.mkdir(folder, { recursive: true });
  return { ...(await openInMemory(resolved, files)), files, fileSystem };
}

/** A project that `openProject` opened: its files in memory, and the file system they came from. */
export type ReadProject = Project & {
  /** Its files, in memory. */
  files: MemoryFiles;
  /** The file system that it came from, where a save writes it back. */
  fileSystem: FileCalls;
};
