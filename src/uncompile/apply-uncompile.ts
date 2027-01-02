/**
 * The last step of an uncompile: it makes the changes on the project in memory, checks that the
 * project then compiles to the files, compares everything again with what it read, and saves.
 */
import * as path from 'pathe';
import { applyChangeSet, withEdits } from '../compile/apply-change-set.ts';
import { readFormatFile } from '../compile/compile-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { leavesOut } from '../compile/drift-report.ts';
import type { DriftReport } from '../compile/drift-report.ts';
import { joinedFormats } from '../compile/joined-formats.ts';
import { newFileLines, ingestNewFiles } from '../compile/new-files-in.ts';
import { updatedFiles } from '../compile/updated-files.ts';
import type { UpdatedFile } from '../compile/updated-files.ts';
import { inRun } from '../markdown/run-reads.ts';
import { escapedMarks } from '../document/resolve-markup.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { copyInMemory } from '../project/copy-in-memory.ts';
import { bytesIfThere } from '../project/file-reads.ts';
import { sameBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import type { Project } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import type { ProjectChanges, SaveResult } from '../project/save-types.ts';
import {
  checkOfNew,
  comparedWith,
  compileCheck,
  linesOfNew,
  writtenTexts,
} from './compile-check.ts';
import { cannotComeIn } from './file-ties.ts';
import type { UncompileRead } from './read-uncompile.ts';
import type { UncompileChanges } from './uncompile-changes.ts';

/** How the save goes. */
export interface ApplyOptions {
  /** Removes what a write cut short left beside the project first. By default, the save stops on it. */
  removeLeftovers?: boolean | undefined;
  /**
   * Hears that nothing changed since the read, right before the write, with the files that come in whole. It
   * hears the text of each file that the project then compiles to too, by its full path.
   */
  beforeWrite?: (
    cameIn: readonly FileIn[],
    texts: ReadonlyMap<string, string>,
  ) => void | Promise<void>;
  /** Looks for the linked images outside the project's folder, as `saveProject` takes it. */
  looksOutside?: ProjectChanges['looksOutside'];
}

/** A file of the output folder that came in whole, so that the project holds all that it says. */
export interface FileIn extends Pick<UpdatedFile, 'items'> {
  /** Its path from the output folder. The one file of a compile to one file has its name. */
  file: string;
  /** Its bytes, as the uncompile read them. */
  bytes: Uint8Array;
}

/** What an uncompile wrote. */
export interface AppliedUncompile {
  /** What the save wrote and removed, with its own warnings. */
  saved: SaveResult;
  /** What the person should know: what stayed out, and where the compile differs from a file. */
  warnings: string[];
  /** Whether each change went in, and the project compiles to the files but for its own changes. */
  isWhole: boolean;
  /** Each file that came in whole. */
  cameIn: FileIn[];
}

/** The compile of the project with changes that nothing wrote, by a copy in memory. */
async function textsAfter(
  { given: { output }, models: { asked, options, order } }: UncompileRead,
  project: Project,
  changes: ProjectChanges,
): Promise<Map<string, string>> {
  const copy = copyInMemory(project);
  await saveProject(copy, changes);
  return await writtenTexts(await order.ordered(await readModel(copy, asked)), output, options);
}

/** The changes of an uncompile, made on the project in memory, for a save of them. */
export interface PreparedUncompile extends Omit<AppliedUncompile, 'saved'> {
  /** The project with the changes in it, which no file has yet. */
  project: Project;
  /** The text of each file that the project with the changes compiles to, by its full path. */
  texts: ReadonlyMap<string, string>;
  /** What the save writes besides the project itself. */
  changes: Pick<ProjectChanges, 'documents' | 'formats'>;
  /** The warnings that name the files that the compile writes with other escapes alone. */
  escaped: readonly string[];
  /** The new files that can't come in, which the warnings name with why. */
  refused: readonly string[];
}

/**
 * Makes the changes that map back on the project in memory, and writes nothing. A change that waits or
 * can't map back stays out, and `found` names it.
 *
 * @param read - What `readUncompile` read. The changes go into its project in memory, so a read takes
 *   one of these. Before the save, `read.stopOnChanges()` says whether all is still as it was read.
 * @param found - What `uncompileChanges` found of the same read.
 * @throws Error When the changes of the read were made before.
 */
export async function prepareUncompile(
  read: UncompileRead,
  found: UncompileChanges,
): Promise<PreparedUncompile> {
  return await inRun(() => prepared(read, found));
}

/**
 * What a dry run says of the files that the compile would write with other escapes alone. The compile
 * tells, so the changes go into the project in memory, as `prepareUncompile` makes them. A compile that
 * escapes no star and no underscore by itself runs no more for it.
 *
 * @param read - What `readUncompile` read, which can take no other changes after.
 * @param found - What `uncompileChanges` found of the same read.
 */
export async function escapedWarnings(
  read: UncompileRead,
  found: UncompileChanges,
): Promise<readonly string[]> {
  const { text } = found.from.models.model.settings;
  if (escapedMarks(text.richText) !== 'emphasis') {
    return [];
  }
  return (await prepareUncompile(read, found)).escaped;
}

/**
 * Makes the changes that map back, and saves the project. A change that waits or can't map back stays
 * out, and `found` names it. Right before the write, it compares the project, the compiled files and
 * the last commit with what it read.
 *
 * @param read - What `readUncompile` read. The changes go into its project in memory, so a read takes
 *   one apply. To try again after a stop, read again.
 * @param found - What `uncompileChanges` found of the same read.
 * @param options - How the save goes.
 * @throws {@link ChangedSinceReadError} When something changed since the read. Nothing is written.
 * @throws Error When the read was applied before, and what stopped the save.
 */
export async function applyUncompile(
  read: UncompileRead,
  found: UncompileChanges,
  { removeLeftovers, beforeWrite, looksOutside }: ApplyOptions = {},
): Promise<AppliedUncompile> {
  return await inRun(async () => {
    const { project, changes, warnings, isWhole, cameIn, texts } = await prepared(read, found);
    const saved = await saveProject(project, {
      ...changes,
      removeLeftovers,
      looksOutside,
      beforeWrite: async () => {
        await read.stopOnChanges();
        await beforeWrite?.(cameIn, texts);
      },
    });
    return { saved, warnings, isWhole, cameIn };
  });
}

/**
 * The project's compile format where a picked setting changed it, for the save to write. The files in
 * memory then hold the format as the disk does, so that the save finds it changed, and names it.
 */
async function formatSet({ models }: UncompileRead): Promise<FoundFormat[]> {
  const { held, start, model } = models;
  const { file } = model.format;
  const was = await bytesIfThere(start.held.files.promises, file);
  if (was === undefined || sameBytes(was, await held.files.promises.readFile(file))) {
    return [];
  }
  const format = await readFormatFile(file, held.files.promises);
  held.files.takeIn(file, was);
  return [format];
}

/**
 * The files that came in whole: each whose changes are all in, that the project with the changes writes,
 * and that the check at the end did not find to differ.
 */
async function filesIn(
  { given: { output }, models }: UncompileRead,
  report: DriftReport,
  made: ReadonlyMap<string, string[]>,
  after: ReadonlyMap<string, string>,
  differs: readonly string[],
): Promise<FileIn[]> {
  const updated = updatedFiles(report).filter(({ isWhole }) => isWhole);
  const news = [...made].map(([file, items]) => ({ file, items }));
  const found: FileIn[] = [];
  for (const { file, items } of [...updated, ...news]) {
    if (after.has(file) && !differs.includes(file)) {
      const bytes = await models.held.files.promises.readFile(file);
      found.push({ file: path.relative(output, file) || path.basename(file), bytes, items });
    }
  }
  return found;
}

/** Makes the changes in memory, as `prepareUncompile` does. */
async function prepared(
  read: UncompileRead,
  { from, set, fixes, report, languages, readFile }: UncompileChanges,
): Promise<PreparedUncompile> {
  if (read.isApplied) {
    throw new Error('The changes of this read went into the project before. Read it again.');
  }
  read.isApplied = true;
  const { toolFiles, models } = from;
  const { model, committed, options } = models;
  const { output } = read.given;
  const before = await writtenTexts(model, output, options);
  const changed = applyChangeSet(model, set, committed.project, fixes);
  const taken = await ingestNewFiles(model, set.newFiles, output, styleRoles(model.project));
  const documents = await withEdits(model, changed, taken.edits);
  const refused = taken.problems.map(({ file, problems }) => ({
    file,
    lines: problems.map((problem) => cannotComeIn(file, problem)),
  }));
  const ofSettings = await formatSet(from);
  const formats = joinedFormats([...ofSettings, ...languages.formats, ...(taken.formats ?? [])]);
  const isLeft = leavesOut(report) || refused.length > 0 || toolFiles.length > 0;
  const after = await textsAfter(from, model.project, { documents, formats });
  const compared = { ...(await comparedWith(from, set)), before, after };
  const checked = await compileCheck({ ...compared, read: readFile }, from.readsDisk);
  // A run that leaves something out names it, so only one that takes all in says all that differs.
  const check = isLeft || report.conflicts.length > 0 ? checkOfNew(checked, taken.made) : checked;
  return {
    project: model.project,
    texts: after,
    changes: { documents, formats },
    warnings: [
      ...languages.passedOver,
      ...newFileLines(taken),
      ...refused.flatMap(({ lines }) => lines),
      ...check.lines,
      ...(await linesOfNew(checked, taken.made, { after, read: readFile })),
    ],
    escaped: check.escaped,
    refused: refused.map(({ file }) => file),
    cameIn: await filesIn(
      from,
      report,
      taken.made,
      after,
      checked.wrong.map(({ file }) => file),
    ),
    isWhole: !isLeft && check.isOwn,
  };
}
