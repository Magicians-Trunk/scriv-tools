/** The last look of a save at the files that it changes, so that it goes over no other save's. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { firstNamed, listed } from '../compile/copy-choice.ts';
import { ChangedSinceReadError } from './changed-since-read.ts';
import { bytesIfThere } from './file-reads.ts';
import type { FileStep } from './file-step.ts';
import { sameBytes } from './files.ts';
import { inAnyCase } from './in-any-case.ts';
import type { MemoryFiles } from './memory-files.ts';

/** The file that a step changes, if it changes one. */
const fileIn = (step: FileStep): string[] => (step.kind === 'removeFolder' ? [] : [step.file]);

/**
 * Stops a save where a file that it changes is not on the file system as the project has it, such as
 * after a save of another process. A file that the project never read has nothing to compare.
 *
 * @param dir - The project's `.scriv` folder.
 * @param fileSystem - The file system that the save writes to.
 * @param files - The project's files in memory, before the save changes them.
 * @param steps - The steps of the save.
 * @param edited - The files that a call changed in memory since the last save.
 * @throws {@link ChangedSinceReadError} Which files.
 */
export async function refuseChangedFiles(
  dir: string,
  fileSystem: FileCalls,
  files: MemoryFiles,
  steps: readonly FileStep[],
  edited: readonly FileStep[] = [],
): Promise<void> {
  const held = files.all();
  const passed = new Set(edited.flatMap(fileIn));
  const removed = steps.flatMap((step) => (step.kind === 'remove' ? [step.file] : []));
  const changed: string[] = [];
  for (const file of new Set(steps.flatMap(fileIn))) {
    const had = held.get(file);
    // On a disk that keeps no case apart, a new name in another case finds the old file.
    const isRenamed = had === undefined && removed.some((old) => inAnyCase(old, file));
    if (passed.has(file) || files.isUnread(file) || isRenamed) {
      continue;
    }
    const now = await bytesIfThere(fileSystem, file);
    if (!sameBytes(now, had)) {
      changed.push(path.relative(dir, file));
    }
  }
  if (changed.length > 0) {
    throw new ChangedSinceReadError(listed(firstNamed(changed), 'and'));
  }
}
