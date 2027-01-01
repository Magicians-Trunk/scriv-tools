/** The project that a command works on, read from the disk into memory with the home folder. */
import * as os from 'node:os';
import type { FormatRequest } from '../compile/format-request.ts';
import { takeInFormat } from '../compile/take-in.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { homedAt } from '../project/home-folder.ts';
import type { Project } from '../project/project.ts';
import { openProject } from '../project/open-project.ts';
import type { ReadProject } from '../project/open-project.ts';

/**
 * A project whose files give the home folder, where a compile finds an image whose path starts
 * with `~`.
 *
 * @param project - The project.
 * @returns The project, with the same files in memory.
 */
export const withHome = <T extends Project>(project: T): T => homedAt(project, () => os.homedir());

/**
 * Reads the project that a command names from the disk into memory, with the home folder.
 *
 * @param input - The `.scrivx` file or the `.scriv` folder.
 * @param options - Whether an edit stops on a new picture outside the project.
 * @returns The project, whose save writes back to the disk.
 */
export async function projectAt(
  input: string,
  options?: Parameters<typeof openProject>[2],
): Promise<ReadProject> {
  return withHome(await openProject(input, undefined, options));
}

/**
 * Reads the project that a command compiles, with the compile format that `format` names. When
 * `format` is the path of a format file, it takes that file in first.
 *
 * @param input - The project, as `projectAt` takes it.
 * @param format - The name, file name or path of the compile format, alone or with the file type, or
 *   none for the last used.
 * @param onWarning - Hears of each warning of the read, as `readModel` gives it.
 * @returns The project, and its model ready to compile.
 */
export async function modelAt(
  input: string,
  format: string | FormatRequest | undefined,
  onWarning?: Parameters<typeof readModel>[2],
): Promise<{ project: ReadProject; model: ScrivenerModel }> {
  const project = await projectAt(input);
  await takeInFormat(project, format);
  return { project, model: await readModel(project, format, onWarning) };
}
