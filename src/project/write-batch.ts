/**
 * The writes of a save in batches. Each file goes to a temporary file beside it, and the disk syncs
 * those together, which takes a fraction of the time of one sync after another. Then each moves into
 * its place, in order, and each folder syncs once.
 */
import type { FileCalls, OpenFile } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { notThere } from './file-reads.ts';
import { inAnyCase } from './in-any-case.ts';
import { isSnapshotFile } from './item-folders.ts';
import type { FileStep } from './file-step.ts';
import { isProjectFile } from './project-names.ts';
import { folderNotSynced, syncFolderAsync, temporaryFor } from './whole-writes.ts';

/** How many files or folders the disk syncs at the same time. */
const SYNCS_AT_ONCE = 4;

/** A step that writes a file. */
export type WriteStep = Extract<FileStep, { kind: 'write' }>;

/** Whether a step writes a file. */
export const isWrite = (step: FileStep): step is WriteStep => step.kind === 'write';

/** The most files in a batch: each stays open until the disk holds it. */
export const BATCH_FILES = 32;

/** The most bytes in a batch, so that a save never needs room on the disk for a project twice. */
export const BATCH_BYTES = 16_777_216;

/**
 * Whether a write starts a batch after `batch`. The `.scrivx` does, so that the disk holds every
 * file and folder that it names, and the first write after the snapshots does, so that the disk
 * holds the text that a snapshot keeps. So does a file that the batch writes already.
 */
function startsBatch(batch: readonly WriteStep[], { file, bytes }: WriteStep): boolean {
  const size = batch.reduce((total, each) => total + each.bytes.length, bytes.length);
  return (
    batch.length === BATCH_FILES ||
    size > BATCH_BYTES ||
    isProjectFile(file) ||
    (isSnapshotFile(batch.at(-1)!.file) && !isSnapshotFile(file)) ||
    batch.some((each) => inAnyCase(each.file, file))
  );
}

/**
 * The steps of a save in groups, in their order: the writes that can go in one batch, or one other
 * step alone.
 *
 * @param steps - The steps, in the order to make them.
 * @returns Each group.
 */
export function batchesOf(steps: readonly FileStep[]): FileStep[][] {
  const batches: FileStep[][] = [];
  let batch: WriteStep[] = [];
  for (const step of steps) {
    if (!isWrite(step)) {
      batches.push([step]);
      batch = [];
    } else if (batch.length > 0 && !startsBatch(batch, step)) {
      batch.push(step);
    } else {
      batch = [step];
      batches.push(batch);
    }
  }
  return batches;
}

/** A file as the disk has it, to tell whether another app changed it. None for no file. */
async function sightingOf(fileSystem: FileCalls, file: string): Promise<string | undefined> {
  try {
    const { size, mtimeMs, ino } = await fileSystem.stat(file);
    return [size, mtimeMs, ino].join(' ');
  } catch (failed) {
    if (notThere(failed)) {
      return undefined;
    }
    throw failed;
  }
}

/** A write whose bytes are in its temporary file. */
interface Staged {
  step: WriteStep;
  temporary: string;
  /** The file in its place as the batch found it. */
  found: string | undefined;
}

/** Stops where a file is no longer as the batch found it. */
async function refuseChanged(fileSystem: FileCalls, { step, found }: Staged): Promise<void> {
  if ((await sightingOf(fileSystem, step.file)) !== found) {
    throw new Error(
      `${step.file} changed on the disk during the save. The save stopped, and did not write over it.`,
    );
  }
}

/**
 * The folders that a write into `folder` changes: itself, and where the write made folders, each
 * one above it up to the one that holds `made`, the first that it made.
 */
function foldersChanged(folder: string, made: string | undefined): string[] {
  const folders = [folder];
  const above = made === undefined ? '' : path.relative(path.dirname(made), folder);
  for (const _ of above.split('/').filter((name) => name !== '')) {
    folders.push(path.dirname(folders.at(-1)!));
  }
  return folders;
}

/**
 * Syncs files or folders to the disk, a few at the same time. One that fails stops the rest, once
 * those that run with it end, so that nothing still runs as the caller cleans up.
 *
 * @param all - What to sync, in order.
 * @param sync - Syncs one of them.
 * @throws What stopped the first of them, in their order, that failed.
 */
export async function syncEach<T>(
  all: readonly T[],
  sync: (each: T) => Promise<void>,
): Promise<void> {
  for (let at = 0; at < all.length; at += SYNCS_AT_ONCE) {
    const some = await Promise.allSettled(all.slice(at, at + SYNCS_AT_ONCE).map(sync));
    const failed = some.find((each) => each.status === 'rejected');
    if (failed) {
      throw failed.reason;
    }
  }
}

/** Syncs each folder, given with a file in it that the write put in place. */
const syncFolders = (fileSystem: FileCalls, folders: ReadonlyMap<string, string>): Promise<void> =>
  syncEach([...folders], ([folder, file]) =>
    syncFolderAsync(fileSystem, folder).catch((failed: unknown) => {
      throw folderNotSynced(file, failed);
    }),
  );

/** Closes each file held open, and lets go of it. */
async function closeAll(open: OpenFile[]): Promise<void> {
  for (let held = open.pop(); held; held = open.pop()) {
    await held.close();
  }
}

/**
 * Writes files whole, as `writeFileWholeAsync` writes one. It writes every temporary file, and syncs
 * each. It then looks at every file once more, and moves each temporary file into its place, in
 * order, with one more look right before. At the end it syncs each folder that changed, once. A
 * failure before the first move leaves every file as it was. A failure takes away each temporary
 * file not in its place, and syncs the folders of those that are, where the system lets it.
 *
 * @param fileSystem - The file system that holds the files.
 * @param steps - The writes, in the order to move them.
 * @param landed - Hears of each write once its file is in its place.
 * @throws Error What stopped a write, as the system gave it, or that a file changed on the disk
 *   since the batch started.
 * @throws {@link FolderSyncError} When the files are in place, but a folder would not sync after.
 */
export async function writeBatch(
  fileSystem: FileCalls,
  steps: readonly WriteStep[],
  landed: (step: WriteStep) => void,
): Promise<void> {
  const staged: Staged[] = [];
  const open: OpenFile[] = [];
  /** Each folder to sync, with a file of the batch that is in it. */
  const folders = new Map<string, string>();
  let placed = 0;
  try {
    for (const step of steps) {
      const folder = path.dirname(step.file);
      const made = await fileSystem.mkdir(folder, { recursive: true });
      for (const changed of foldersChanged(folder, made)) {
        folders.set(changed, step.file);
      }
      const temporary = temporaryFor(step.file);
      staged.push({ step, temporary, found: await sightingOf(fileSystem, step.file) });
      const held = await fileSystem.open(temporary, 'w');
      open.push(held);
      await held.writeFile(step.bytes);
    }
    await syncEach(open, (held) => held.sync());
    await closeAll(open);
    for (const each of staged) {
      await refuseChanged(fileSystem, each);
    }
    for (const each of staged) {
      await refuseChanged(fileSystem, each);
      await fileSystem.rename(each.temporary, each.step.file);
      placed += 1;
      landed(each.step);
    }
  } catch (failed) {
    // What stopped the batch is what to say, whatever its clean-up then meets.
    for (const held of open) {
      await held.close().catch(() => undefined);
    }
    for (const { temporary } of staged.slice(placed)) {
      await fileSystem.rm(temporary, { force: true }).catch(() => undefined);
    }
    if (placed > 0) {
      await syncFolders(fileSystem, folders).catch(() => undefined);
    }
    throw failed;
  }
  await syncFolders(fileSystem, folders);
}
