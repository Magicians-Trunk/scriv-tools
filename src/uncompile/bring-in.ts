/**
 * The changes to the compiled files that a person chose, made on the project in memory, for a program
 * that holds the project and saves it itself. It writes nothing: it gives the files that the save writes.
 */
import * as path from 'pathe';
import { driftLines } from '../compile/drift-lines.ts';
import type { DriftReport } from '../compile/drift-report.ts';
import { pickedFixes } from '../compile/fix-picks.ts';
import { isContested } from '../compile/updated-files.ts';
import { inRun } from '../markdown/run-reads.ts';
import { copyInMemory } from '../project/copy-in-memory.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import type { ProjectChanges } from '../project/save-types.ts';
import { prepareUncompile } from './apply-uncompile.ts';
import type { FileIn } from './apply-uncompile.ts';
import { NOTHING } from './changed-files.ts';
import type { ChangedFile } from './changed-files.ts';
import { apartRead, saidFiles } from './files-to-bring-back.ts';
import type { DriftLook, FolderDrift } from './folder-drift.ts';
import { changesWith, stoppingRead } from './picked-look.ts';
import type { DroppedFix, PickedFix } from './picked-look.ts';
import { sharedMoves } from './shared-moves.ts';
import type { ItemsOfMove } from './shared-moves.ts';
import { tiedWith } from './tied-changes.ts';
import { settingLines, uncompileChanges } from './uncompile-changes.ts';
import type { UncompileFiles } from './uncompile-models.ts';

/** What the person chose. */
export interface ChosenChanges {
  /** The files as the person saw them. */
  shown: readonly ChangedFile[];
  /** The fixes that the person picked. */
  picks: readonly PickedFix[];
  /** The keys of the changes that stay out. */
  leave: readonly string[];
}

/** The files that a save of the project writes and removes, by their paths in the project. */
export interface MadeFiles {
  /** The path of each file to write, with its bytes. */
  written: [string, Uint8Array][];
  /** The path of each file to remove. */
  removed: string[];
  /** What each of those files held as the project was read. None for a file that is new. */
  was: [string, Uint8Array | undefined][];
  /** The items that hold the two halves of a move, by their binder IDs. */
  moves: ItemsOfMove[];
}

/** What came of the changes that a person chose. */
export type BroughtIn =
  | {
      /** The files are not as the person saw them. Nothing is made. */
      state: 'changed';
      /** The files as they are now, to show the person again. */
      files: ChangedFile[];
      /** The picked fixes that do not hold for the files as they are now. */
      dropped: DroppedFix[];
    }
  | {
      /** Some chosen changes can't come in with what the others do. Nothing is made. */
      state: 'stays-out';
      /** The changes that can't come in. */
      changes: {
        /** The key of the change, as `ShownChange` has it. */
        key: string;
        /** Why it can't come in. */
        words: string;
      }[];
    }
  | {
      /** The chosen changes are in the project's files, in memory. A save writes them. */
      state: 'made';
      /** The files to save. */
      files: MadeFiles;
      /** What came in, in the words of the command. */
      lines: string[];
      /** What stays out, and why, in the words of the command. */
      staysOut: string[];
      /** What the person should know, such as where the compile still differs. */
      warnings: string[];
      /** Each file of the output folder that came in whole. */
      cameIn: FileIn[];
    };

/** What some files of a project hold. None for one that is not there. */
async function heldIn(files: MemoryFiles, names: readonly string[]) {
  const there = files.stamps();
  const held: [string, Uint8Array | undefined][] = [];
  for (const file of names) {
    held.push([file, there.has(file) ? await files.promises.readFile(file) : undefined]);
  }
  return held;
}

/** The items that go to the Trash with a file that went. */
const trashedWith = ({ lines }: ChangedFile) =>
  lines.filter(({ facts }) => facts?.kind === 'gone').map(({ items }) => items);

/** What a person sees of the changes of some files, without the questions that a look adds on demand. */
const seenIn = (files: readonly ChangedFile[]) =>
  JSON.stringify(
    files.map((each) => [
      each.file,
      each.from,
      each.changes,
      each.whole,
      each.together,
      trashedWith(each),
    ]),
  );

/** What tells a change from another in two runs, whose keys can differ. */
const sameIn = ({ file }: ChangedFile, change: ChangedFile['changes'][number]) =>
  JSON.stringify([file, change.part, change.item?.id, change.before, change.after]);

/** The chosen changes that come in with every other, and no longer do while some are left out. */
function stayingOut(
  chosen: readonly ChangedFile[],
  now: readonly ChangedFile[],
  leave: ReadonlySet<string>,
) {
  const maps = new Map(
    now.flatMap((file) => file.changes.map((change) => [sameIn(file, change), change] as const)),
  );
  const seen = new Set(
    chosen.flatMap((file) => file.changes.map((change) => sameIn(file, change))),
  );
  // A change can come apart once others are left out, so none of its parts is the change that was seen.
  const apart = new Map(
    now.map((file) => [
      file.file,
      file.changes.find((change) => change.maps === 'none' && !seen.has(sameIn(file, change))),
    ]),
  );
  const stays: { key: string; words: string }[] = [];
  for (const file of chosen) {
    for (const change of file.changes) {
      const after = maps.get(sameIn(file, change)) ?? apart.get(file.file);
      if (change.maps !== 'none' && !leave.has(change.key) && after?.maps === 'none') {
        stays.push({ key: change.key, words: after.words });
      }
    }
    const { whole } = file;
    const why = now.find((each) => each.whole?.key === whole?.key)?.whole?.why;
    if (whole?.comesIn && !leave.has(whole.key) && why !== undefined) {
      stays.push({ key: whole.key, words: why });
    }
  }
  return stays;
}

/** Each change of some files, and what each file does as a whole, with whether it comes in. */
const eachIn = (files: readonly ChangedFile[]) =>
  files.flatMap((file) => [
    ...file.changes.map((change) => ({
      key: change.key,
      same: sameIn(file, change),
      comesIn: change.maps !== 'none',
    })),
    ...(file.whole ? [{ ...file.whole, same: file.whole.key }] : []),
  ]);

/**
 * The changes that the person saw stay out, and that come in once others are left out. An example is a
 * file that went, which waits on a new file that can be it.
 */
function unaskedIn(
  seen: readonly ChangedFile[],
  now: readonly ChangedFile[],
  out: ReadonlySet<string>,
): string[] {
  const comes = new Set(
    eachIn(now)
      .filter(({ comesIn }) => comesIn)
      .map(({ same }) => same),
  );
  return eachIn(seen)
    .filter(({ key, same, comesIn }) => !comesIn && comes.has(same) && !out.has(key))
    .map(({ key }) => key);
}

/** A report of what comes into the project alone, without what stays out or is left to check. */
const cameIn = (report: DriftReport): DriftReport => ({
  ...report,
  linksLeft: [],
  writtenOtherwise: [],
  changes: report.changes.filter(
    (change) => change.maps !== 'none' && !isContested(change, report),
  ),
  conflicts: [],
  newFiles: [],
  moved: report.moved.filter(({ reasons }) => reasons === undefined),
  gone: report.gone.filter(({ reasons }) => reasons === undefined),
});

/** The files that came in with no change of theirs left out. */
function wholeIn(
  taken: readonly FileIn[],
  files: readonly ChangedFile[],
  out: ReadonlySet<string>,
  output: string,
): FileIn[] {
  const leftIn = new Set(
    files
      .filter((each) => eachIn([each]).some(({ key }) => out.has(key)))
      .map(({ file }) => path.relative(output, file)),
  );
  // The caller keeps a record of a folder's files, and the output of a compile to one file is none.
  const isOneFile = files.some(({ file }) => file === output);
  return isOneFile ? [] : taken.filter(({ file }) => !leftIn.has(file));
}

/** What a save of the changes writes, from a copy of the project in memory. */
async function savedInMemory(
  project: Project,
  changes: ProjectChanges,
): Promise<{ warnings: string[]; files: Omit<MadeFiles, 'moves'> }> {
  const copy = copyInMemory(project);
  const { warnings } = await saveProject(copy, changes);
  const { written, removed } = copy.files.takeChanges();
  const inProject = (file: string) => path.relative(copy.dir, file);
  const was = await heldIn(project.files, [...written.keys(), ...removed]);
  return {
    warnings,
    files: {
      written: [...written].map(([file, bytes]) => [inProject(file), bytes]),
      removed: [...removed].map(inProject),
      was: was.map(([file, bytes]) => [inProject(file), bytes]),
    },
  };
}

/**
 * Makes the changes that a person chose, in memory. Right before it gives them, it compares the project,
 * the compiled files and the last commit with what it read.
 *
 * @param given - The project, its compiled files, and the file system that holds them.
 * @param drift - What a look right before this found.
 * @param chosen - What the person chose, and the files as they saw them.
 * @param look - A signal that stops it.
 * @returns The files that a save writes, or why it made none.
 * @throws {@link ChangedSinceReadError} When something changed while it ran.
 * @throws The signal's reason, where it stops the run.
 */
export async function bringIn(
  given: UncompileFiles,
  { kept }: Extract<FolderDrift, { state: 'compared' }>,
  { shown, picks, leave }: ChosenChanges,
  { stop }: Pick<DriftLook, 'stop'> = {},
): Promise<BroughtIn> {
  return await inRun(async () => {
    const apart = [...(kept.found?.apart.keys() ?? [])];
    const read = stoppingRead(await apartRead(given, kept.last.compile, apart), stop);
    const { found, dropped, picked } = await changesWith(read, picks);
    const files = await saidFiles({ ...found, picked }, read, apart);
    if (dropped.length > 0 || seenIn(files) !== seenIn(shown)) {
      return { state: 'changed', files, dropped };
    }
    const out = new Set(leave);
    const parted = tiedWith(files, leave, true).map(({ key, why }) => ({ key, words: why }));
    if (parted.length > 0) {
      return { state: 'stays-out', changes: parted };
    }
    const isOfLeft = ({ id }: PickedFix) =>
      files.some(({ choices }) =>
        choices.some(
          ({ answer, keys }) =>
            answer === id && keys.length > 0 && keys.every((key) => out.has(key)),
        ),
      );
    const made = picks.filter((pick) => !isOfLeft(pick));
    const triesIn = new Set(made.filter(({ kind }) => kind === 'setting').map(({ file }) => file));
    const without = async () => {
      const set = await uncompileChanges(
        read,
        pickedFixes(new Set(made.map(({ id }) => id))),
        {},
        { leave: [...out], triesIn },
      );
      return { set, after: await saidFiles({ ...set, offered: [] }, read, []) };
    };
    // Each change that would come in unasked is left out too, until none is left.
    const settled = async (): ReturnType<typeof without> => {
      const now = await without();
      const unasked = unaskedIn(files, now.after, out);
      if (unasked.length === 0) {
        return now;
      }
      unasked.forEach((key) => out.add(key));
      return await settled();
    };
    const { set, after } = await settled();
    const changes = stayingOut(files, after, out);
    if (changes.length > 0) {
      return { state: 'stays-out', changes };
    }
    // The changes rename items, and the lines name each as it was.
    const { project: now, documents } = set.from.models.model;
    const ofItems = await driftLines(cameIn(set.report), now.binder, documents.promises);
    const { newFiles } = set.report;
    const moves = sharedMoves(set, after);
    const ofNew = await driftLines({ ...NOTHING, newFiles }, now.binder, documents.promises);
    const {
      project,
      changes: toSave,
      warnings,
      refused,
      cameIn: whole,
    } = await prepareUncompile(read, set);
    const [ofRefused, ofTaken] = [true, false].map((isRefused) =>
      ofNew.filter((_, at) => refused.includes(newFiles[at]!.file) === isRefused),
    );
    const cameLines = new Set([...settingLines(set.report), ...ofItems, ...ofTaken!]);
    // The warnings name each refused file with why.
    const said = new Set([...cameLines, ...ofRefused!]);
    const saved = await savedInMemory(project, toSave);
    await read.stopOnChanges();
    stop?.throwIfAborted();
    return {
      state: 'made',
      files: { ...saved.files, moves },
      lines: set.lines.filter((line) => cameLines.has(line)),
      staysOut: set.lines.filter((line) => !said.has(line)),
      warnings: [...warnings, ...saved.warnings],
      cameIn: wholeIn(whole, files, out, given.output),
    };
  });
}
