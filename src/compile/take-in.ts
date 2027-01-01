/** What a read of a project takes into its files in memory from outside its folder. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { notThere } from '../project/file-reads.ts';
import { isOutside } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { filesFoundIn } from '../project/open-project.ts';
import type { ReadProject } from '../project/open-project.ts';
import { FORMAT_EXTENSION } from './compile-format.ts';
import { formatRequest } from './format-request.ts';
import type { FormatRequest } from './format-request.ts';

/** Nothing, for a path where nothing is. Throws any other failure, as the file system gave it. */
function nothingThere(failed: unknown): undefined {
  if (!notThere(failed)) {
    throw failed;
  }
  return undefined;
}

/**
 * Takes the file or folder at a path into `files`, or that nothing is there. It reads a file, and
 * lists a folder, whose files the origin of `files` reads when a call needs them. A link in the folder
 * to a file that is not there stays not there.
 *
 * @param files - The files in memory, made with `fileSystem` as their origin.
 * @param fileSystem - The file system to look at.
 * @param at - The path.
 * @throws Error What stopped a look or a read, as the file system gave it.
 */
export async function takeInFrom(
  files: MemoryFiles,
  fileSystem: FileCalls,
  at: string,
): Promise<void> {
  const found = await fileSystem.stat(at).catch(nothingThere);
  if (!found) {
    files.takeIn(at, undefined);
    return;
  }
  if (!found.isDirectory()) {
    files.takeIn(at, await fileSystem.readFile(at));
    return;
  }
  for (const [file, as] of await filesFoundIn(fileSystem, at, true)) {
    files.takeInUnread(file, as);
  }
}

/**
 * Takes each file or folder that a caller reads outside the project's folder into the project's
 * files in memory, from the file system that the project came from, as it is there now. It lists a
 * folder, and the project reads each file of it that a call needs. A path where nothing is stays not
 * there. A path inside the project's folder is in memory already.
 *
 * @param project - The project, as `openProject` read it.
 * @param paths - The paths, from the working folder. An `undefined` one names nothing.
 * @throws Error What stopped a read, as the file system gave it.
 */
export async function takeInOutside(
  project: ReadProject,
  paths: readonly (string | undefined)[],
): Promise<void> {
  const outside = paths
    .filter((given) => given !== undefined)
    .map((given) => path.resolve(given))
    .filter((at) => isOutside(project.dir, at));
  // One path after another, since each looks at as many files at once as the system allows.
  for (const at of outside) {
    await takeInFrom(project.files, project.fileSystem, at);
  }
}

/** The path of the compile format file that `asked` names, where it is outside the project's folder. */
export function outsideFormat(
  { dir }: Pick<ReadProject, 'dir'>,
  asked: string | FormatRequest | undefined,
): string | undefined {
  const { format } = formatRequest(asked);
  const file = format?.endsWith(FORMAT_EXTENSION) ? path.resolve(format) : undefined;
  return file !== undefined && isOutside(dir, file) ? file : undefined;
}

/**
 * Takes in the compile format file that `asked` names, when it is the path of one outside the
 * project's folder. A name or a file name of the project's own format names no file to take in.
 *
 * @param project - The project, as `openProject` read it.
 * @param asked - The name, file name or path of the compile format, alone or with the file type, or
 *   none for the last used.
 */
export async function takeInFormat(
  project: ReadProject,
  asked: string | FormatRequest | undefined,
): Promise<void> {
  await takeInOutside(project, [outsideFormat(project, asked)]);
}
