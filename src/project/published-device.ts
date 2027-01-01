/**
 * The device a published project names: none, for a project this repository commits. This
 * repository's pre-commit step runs `scriv-tools mac-device` on every staged `.scrivx`, so every
 * project committed here names no machine.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { textBytes } from './files.ts';
import { diskCalls } from './local-files.ts';
import { openProject, wholeFolder } from './open-project.ts';
import { makeSteps } from './save-steps.ts';
import { NEUTRAL_DEVICE, writeScrivx } from './scrivx.ts';
import { heldOnDisk } from './turns.ts';
import { refuseUnknown } from './unsupported.ts';

/**
 * Has a project's file give `Mac` as the device that saved it, which names no machine, for a
 * published project, such as one this repository commits. Nothing else in the file changes, its
 * modified date and ModID among it. The function does not write a file that already says `Mac`.
 * A save keeps the device a project file names, so this is the one step that takes the machine's
 * name out. It reads the project as `openProject` does, and writes the file as a save does, to a
 * temporary file beside it that then replaces it.
 *
 * @param input - The `.scrivx` file, or the `.scriv` folder around it.
 * @param fileSystem - The file system the project is on, in the promise form of
 *   @magicians/filesystem. The disk by default.
 * @returns The project file, when the function wrote it.
 * @throws UnsupportedError when the project file holds what the library cannot write back, which
 *   a write would lose. The function writes nothing then.
 * @example
 * ```ts
 * await nameNoMachine('Novel.scriv');
 * ```
 */
export async function nameNoMachine(
  input: string,
  fileSystem: FileCalls = diskCalls,
): Promise<string | undefined> {
  const dir = await wholeFolder(path.resolve(input), fileSystem);
  return await heldOnDisk([dir], fileSystem, () => nameNone(input, fileSystem));
}

/** Reads the project, and takes the machine's name out of its file, while no other process writes it. */
async function nameNone(input: string, fileSystem: FileCalls): Promise<string | undefined> {
  const project = await openProject(input, fileSystem);
  if (project.device === NEUTRAL_DEVICE) {
    return undefined;
  }
  refuseUnknown('the project file', project.unsupported.scrivx);
  const bytes = textBytes(writeScrivx({ ...project, device: NEUTRAL_DEVICE }));
  await makeSteps(project.files, fileSystem, [{ kind: 'write', file: project.file, bytes }]);
  return project.file;
}
