/**
 * The turns of what writes to a project: a save, and a snapshot added, taken or deleted. Each
 * reads the project's files first and writes them after, so two at once could each write over what
 * the other wrote. On the disk they also take turns with other processes, by the project's lock.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { diskCalls } from './local-files.ts';
import { holdProjects } from './project-lock.ts';

/** The last work asked of each project, by its folder, which the next one there waits for. */
const lastIn = new Map<string, Promise<unknown>>();

/**
 * Runs work on a project in its turn, after the work asked there before it, whether that landed or
 * failed. With none under way, the work starts at once, before this returns.
 *
 * @param dir - The project's `.scriv` folder.
 * @param work - The work. It never asks for a turn in the same project and waits for it.
 * @returns What the work gives.
 */
export function inTurn<T>(dir: string, work: () => Promise<T>): Promise<T> {
  const before = lastIn.get(dir);
  const running = before ? before.then(work, work) : work();
  lastIn.set(dir, running);
  const forget = () => {
    if (lastIn.get(dir) === running) {
      lastIn.delete(dir);
    }
  };
  running.then(forget, forget);
  return running;
}

/**
 * Runs a write to projects while no other process writes them, where their files are on this
 * computer's disk. Files in memory have no other process, so there the work starts at once.
 *
 * @param dirs - Each project's `.scriv` folder, there or not, and each other folder or file that the
 *   work alone may write. One that is `undefined` counts for none.
 * @param files - The file system that the work writes to. None for a project in memory alone.
 * @param work - The last look at the files, and the writes.
 * @returns What the work gives.
 * @throws {@link ProjectBusyError} When another process still writes the project after some seconds.
 */
export const heldOnDisk = <T>(
  dirs: readonly (string | undefined)[],
  files: FileCalls | undefined,
  work: () => Promise<T>,
): Promise<T> =>
  files === diskCalls
    ? holdProjects(
        dirs.filter((dir) => dir !== undefined),
        work,
      )
    : work();

/**
 * Runs a write to a project in its turn, as {@link inTurn} does, and with the project's lock, as
 * {@link heldOnDisk} does. The lock comes first, so no turn waits for work that waits for the lock.
 *
 * @param dir - The project's `.scriv` folder.
 * @param files - The file system that the work writes to. None for a project in memory alone.
 * @param work - The last look at the files, and the writes.
 * @returns What the work gives.
 * @throws {@link ProjectBusyError} When another process still writes the project after some seconds.
 */
export const inLockedTurn = <T>(
  dir: string,
  files: FileCalls | undefined,
  work: () => Promise<T>,
): Promise<T> => heldOnDisk([dir], files, () => inTurn(dir, work));
