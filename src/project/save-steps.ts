/**
 * The steps of a save, made where a project's files are: first on the file system it came from,
 * through the promise form of @magicians/filesystem, then in its files in memory, one step after
 * another.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import type { FileStep } from './file-step.ts';
import { FolderSyncError } from './folder-sync-error.ts';
import type { FileWrite } from './held-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { writeFileWholeAsync } from './whole-writes.ts';
import { batchesOf, isWrite, writeBatch } from './write-batch.ts';

/** The most writes in a row that go one after another, since a batch saves them no time. */
const FEW_WRITES = 2;

/**
 * What the system says of a folder that stays, as a removal of a folder leaves it: none there, a
 * file in its place, or something still in it.
 */
const LEFT = new Set(['ENOENT', 'ENOTDIR', 'ENOTEMPTY', 'EEXIST']);

/** Whether a removal of a folder failed because the folder stays, as {@link LEFT} says. */
const folderLeft = (failed: unknown): boolean =>
  LEFT.has(String(Reflect.get(Object(failed), 'code')));

/** Removes a folder once nothing remains in it, and leaves one that stays as it is. */
async function removeFolderOn(fileSystem: FileCalls, folder: string): Promise<void> {
  try {
    await fileSystem.rmdir(folder);
  } catch (failed) {
    if (!folderLeft(failed)) {
      throw failed;
    }
  }
}

/**
 * Makes one step on a file system: a file written whole, a file removed, or a folder removed once
 * nothing remains in it.
 *
 * @param fileSystem - The file system.
 * @param step - The step.
 * @throws Error What stopped the step, as the file system gave it.
 * @throws {@link FolderSyncError} When a written file is in place, but its folder would not sync.
 */
export async function stepOn(fileSystem: FileCalls, step: FileStep): Promise<void> {
  if (step.kind === 'write') {
    await fileSystem.mkdir(path.dirname(step.file), { recursive: true });
    await writeFileWholeAsync(fileSystem, step.file, step.bytes);
  } else if (step.kind === 'remove') {
    await fileSystem.rm(step.file, { force: true });
  } else {
    await removeFolderOn(fileSystem, step.folder);
  }
}

/**
 * The stamp of each file in memory as a save's plan found it, so that the save knows a file that an
 * edit changed since.
 */
export type PlannedStamps = Map<string, number | undefined>;

/**
 * The stamps of files now, for the steps of a save planned now.
 *
 * @param files - The project's files.
 * @returns Each file's stamp.
 */
export const stampsNow = (files: MemoryFiles): PlannedStamps => new Map(files.stamps());

/** Whether an edit changed a file after the plan, so that the files hold what is newer. */
const editedSince = (files: MemoryFiles, planned: PlannedStamps, file: string) =>
  files.stamps().get(file) !== planned.get(file);

/**
 * Makes changes in files as one step, as changes to write back, and keeps the new stamps. A file
 * that an edit changed since the plan stays as the edit left it, as a change that the next save
 * writes.
 */
async function changeIn(
  files: MemoryFiles,
  planned: PlannedStamps,
  changes: readonly FileWrite[],
): Promise<void> {
  const standing = changes.filter(([file]) => !editedSince(files, planned, file));
  const made = files.writeAll(standing);
  // The files make the changes as the call comes, so these stamps are those of the changes.
  for (const [file] of standing) {
    planned.set(file, files.stamps().get(file));
  }
  await made;
}

/**
 * The change that a step makes to files in memory. None for the removal of a folder, since a folder
 * there goes with its last file.
 */
function changesOf(step: FileStep): FileWrite[] {
  if (step.kind === 'removeFolder') {
    return [];
  }
  return [[step.file, step.kind === 'write' ? step.bytes : undefined]];
}

/** Takes one step into files that the file system holds already, so there is nothing to write back. */
function stepLanded(files: MemoryFiles, planned: PlannedStamps, step: FileStep): void {
  for (const [file, bytes] of changesOf(step)) {
    if (!editedSince(files, planned, file)) {
      files.takeIn(file, bytes);
      planned.set(file, files.stamps().get(file));
    }
  }
}

/**
 * Makes one step on a file system, then in files. A write whose folder will not sync is in place
 * on the file system all the same, so the files take it before the failure goes on.
 */
async function stepOnThenIn(
  files: MemoryFiles,
  planned: PlannedStamps,
  fileSystem: FileCalls,
  step: FileStep,
): Promise<void> {
  try {
    await stepOn(fileSystem, step);
  } catch (failed) {
    if (failed instanceof FolderSyncError) {
      stepLanded(files, planned, step);
    }
    throw failed;
  }
  stepLanded(files, planned, step);
}

/**
 * Makes a save's steps in order: each on the file system first, when there is one, then in the
 * files, where it is then no change to write back. Writes that follow each other go in batches, as
 * `writeBatch` makes them. A step that fails stops the rest, and the files
 * then hold what the file system holds, a write whose folder would not sync after among it. A file
 * that an edit changed in memory since the plan keeps the edit, which the next save writes. With no
 * file system, the files take all of the steps as one.
 *
 * @param files - The project's files.
 * @param fileSystem - The file system the project came from. None for a project opened in memory.
 * @param steps - The steps, in the order to make them.
 * @param planned - The stamps of the files as the steps were planned, which this keeps up to date.
 *   Those of now by default.
 * @throws Error What stopped a step, as the file system gave it.
 * @throws {@link FolderSyncError} When a written file is in place, but its folder would not sync.
 */
export async function makeSteps(
  files: MemoryFiles,
  fileSystem: FileCalls | undefined,
  steps: readonly FileStep[],
  planned = stampsNow(files),
): Promise<void> {
  if (!fileSystem) {
    await changeIn(files, planned, steps.flatMap(changesOf));
    return;
  }
  for (const batch of batchesOf(steps)) {
    if (batch.length > FEW_WRITES && batch.every(isWrite)) {
      await writeBatch(fileSystem, batch, (step) => stepLanded(files, planned, step));
    } else {
      for (const step of batch) {
        await stepOnThenIn(files, planned, fileSystem, step);
      }
    }
  }
}

/**
 * The steps that write back what changed in files in memory since their last record, such as the
 * files that a copy wrote straight into a project. It starts their record again from nothing.
 *
 * @param files - The project's files.
 * @returns A step for each file removed, then for each file written.
 */
export function changedSteps(files: MemoryFiles): FileStep[] {
  const { written, removed } = files.takeChanges();
  return [
    ...[...removed].map((file): FileStep => ({ kind: 'remove', file })),
    ...[...written].map(([file, bytes]): FileStep => ({ kind: 'write', file, bytes })),
  ];
}

/**
 * The changes that put a step back in the record of files in memory. The files record a removal
 * only of a file they hold, and they no longer hold one that a call removed, so the file comes back
 * empty first, and then goes.
 */
function changesAgain(step: FileStep): FileWrite[] {
  const changes = changesOf(step);
  return step.kind === 'remove' ? [[step.file, new Uint8Array()], ...changes] : changes;
}

/**
 * Puts the steps back in the record of what changed in files in memory, as `changedSteps` took
 * them, for a save that stopped part way: the next save then makes each one again, a removal too.
 * It puts them all back as one step. A file that an edit changed since has the edit in the record
 * already.
 *
 * @param files - The project's files.
 * @param steps - The steps, as `changedSteps` gave them.
 * @param planned - The stamps of the files as the save was planned.
 */
export const keepSteps = (
  files: MemoryFiles,
  steps: readonly FileStep[],
  planned: PlannedStamps,
): Promise<void> => changeIn(files, planned, steps.flatMap(changesAgain));
