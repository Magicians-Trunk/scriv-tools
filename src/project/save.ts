/**
 * A project's save: every file whose model changed, in the form that Scrivener writes, and
 * nothing else. The save keeps Scrivener's own records of a changed document, the search index
 * and the checksums, up to date with it, and the index's title of a renamed or new item. The
 * records of any other document stay as they are, stale or not.
 */
import * as path from 'pathe';
import { writeFormat } from '../compile/compile-format.ts';
import { compileSettingsXml, compileXml } from '../compile/compile-xml.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { saveSteps } from './save-order.ts';
import { addRecords, imagesLinked, recordsCompared, repairsCompared } from './saved-records.ts';
import type { Project } from './project.ts';
import { stylesFilePath, writeStyles } from './project-styles.ts';
import { scrformat, writeScrformat } from '../compile/scrformat.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { keepWritten, savedScrivx, stampedScrivx } from './saved-scrivx.ts';
import type { StampedScrivx } from './saved-scrivx.ts';
import { writeScrivx } from './scrivx.ts';
import { addDocuments, documentFilesCompared, snapshotChanges } from './saved-documents.ts';
import type { SnapshotChange } from './saved-documents.ts';
import { inLockedTurn } from './turns.ts';
import type { ChecksumRepairs } from './document-checksums.ts';
import { takenOut, takenOutItems, takenOutSteps } from './taken-out.ts';
import { leftoversToRemove } from './sitting-files.ts';
import { isThere } from './file-reads.ts';
import type { FileReads } from './file-reads.ts';
import type { FileStep } from './file-step.ts';
import { readAhead } from './read-ahead.ts';
import type { ReadAhead } from './read-ahead.ts';
import { refuseLeavingWrites } from './leaving-link.ts';
import { refuseChangedFiles } from './saved-over.ts';
import { changedSteps, keepSteps, makeSteps, stampsNow } from './save-steps.ts';
import { refuseUnknown } from './unsupported.ts';
import { preferencesPath } from '../rtf/plain-look.ts';
import { projectFont } from './project-fonts.ts';
import { asWritten, bytesOf, contentIn, modelIn, stylesAsWritten } from './save-content.ts';
import type { ProjectChanges, SaveResult, SavedFile } from './save-types.ts';

/** What to say of a project Scrivener may have open. */
export const OPEN_IN_SCRIVENER =
  'Scrivener may have this project open, and could save over changes made here.';

/**
 * The lock that Scrivener leaves in a project while it has it open.
 *
 * @param dir - The project's `.scriv` folder.
 * @returns The path of its `Files/user.lock`.
 */
export const scrivenerLock = (dir: string): string => path.join(dir, 'Files', 'user.lock');

/**
 * Whether Scrivener may have the project open: it leaves a lock while it does.
 *
 * @param project - The project's folder, and where its files are.
 * @returns Whether `Files/user.lock` is there.
 */
export const scrivenerMayHaveIt = ({
  dir,
  files,
}: Pick<Project, 'dir'> & {
  files: { promises: Pick<FileReads, 'stat'> };
}): Promise<boolean> => isThere(files.promises, scrivenerLock(dir));

/** Whether a save wrote or removed a file, which Scrivener could then save over. */
const changedAny = ({ written, removed }: Pick<SaveResult, 'written' | 'removed'>) =>
  written.length + removed.length > 0;

/** The steps that write and remove a save's files, in the order of `saveSteps`. */
function stepsInOrder(changed: [string, SavedFile][]): FileStep[] {
  const written = changed.flatMap(([file, { content }]): [string, string][] =>
    content === undefined ? [] : [[file, content]],
  );
  const removed = changed.flatMap(([file, { content }]) => (content === undefined ? [file] : []));
  return saveSteps(written, removed).map(([file, content]) =>
    content === undefined
      ? { kind: 'remove', file }
      : { kind: 'write', file, bytes: bytesOf(file, content) },
  );
}

/** The path of each file that the steps change as `kind` says, in order. */
const filesOf = (steps: readonly FileStep[], kind: 'write' | 'remove'): string[] =>
  steps.flatMap((step) => (step.kind === kind ? [step.file] : []));

/**
 * Saves the project: its `.scrivx`, styles and compile settings where the models no longer match
 * the files, the documents and formats given, and nothing else. A project with a file system also
 * writes back first each file that a call wrote or removed in its files in memory since the last
 * save, such as the files of `copySection`. The save stamps an item whose
 * documents changed, and the project when anything did, as Scrivener stamps them. It makes every
 * file before it writes any, so a file that the library cannot write back stops the save with
 * nothing written. On the disk it writes each file whole, and the `.scrivx` after every other
 * file, before it removes any file that the `.scrivx` no longer points at. An item the binder no
 * longer has, as the project file on disk had it, is out of the project for good, as Scrivener's
 * Empty Trash leaves it: the files Scrivener keeps for it go, and its folder once nothing else is
 * in it. An item whose snapshot index cannot be read keeps its snapshots folder, and the save
 * warns of it. One moved to the Trash keeps them. Scrivener keeps an open project in memory and could save over
 * the changes: the save warns of a `user.lock` in the project, and goes ahead.
 *
 * The save starts as the call comes, or where another save of the project, or a change of its
 * snapshots or settings, is under way, once that ends. On the disk it also waits some seconds for
 * another process that writes the project. It first reads each file that it compares,
 * and no other: the files of the documents and formats given, the project's own settings files, and
 * those of Scrivener's records that the changes touch. Then it takes the project and the changes as
 * they are, all at once. An edit made to the project while it waits for those reads is in this
 * save. One made after is not, and stays in the project for the next save. So does a file that an
 * edit changes in the project's files in memory.
 *
 * What the library does not read, a save writes back where it was: the window state's unread
 * parts (`ui-state.ts`), what the compile settings hold that it does not read (a compile still
 * stops on it), the author Scrivener gave each comment, and the device the project file names.
 * The save keeps Scrivener's two records the same way (`search-index.ts`).
 *
 * @param project - The project, as opened and then changed. The save changes its stamps in
 *   place.
 * @param changes - The documents and formats to save with it. None by default. The save clears
 *   each format's `renamedFrom` once it saves the format.
 * @returns The files written and removed, the warnings, and the entries of Scrivener's records
 *   the save changed.
 * @throws Error When `changes` names an item the binder does not have.
 * @throws {@link LeftoverWritesError} When writes cut short left files beside the project, and
 *   `changes.removeLeftovers` is not set: the save then changes nothing.
 * @throws {@link UnsupportedError} When a file to write holds what the library does not know, such
 *   as a changed or emptied synopsis whose file holds bytes that are not UTF-8. It also throws
 *   when text comes for an item whose type keeps a file of its own.
 * @throws Error What stopped a read of one of the files, as the files give it. The save then writes
 *   nothing.
 * @throws {@link LeavingLinkError} When a folder on the way to a file is a link that leads out of the
 *   project. The save then writes nothing.
 * @throws {@link ProjectBusyError} When another process still writes the project after some seconds.
 *   The save then writes nothing.
 * @throws {@link ChangedSinceReadError} When a file that the save changes is no longer on the file
 *   system as the project has it, such as after a save of another process. The save then writes nothing.
 * @throws What `changes.beforeWrite` rejects with. The save then writes nothing.
 * @throws Error When another app changed a file on the disk while the save wrote several. The save
 *   then stops before that file. The files that it moved into their places before stay saved.
 *
 * @example
 * ```ts
 * const project = await openProject('Novel.scriv');
 * setItem(project, project.binder[0]!, { title: 'Chapter One' });
 * const { written, warnings } = await saveProject(project);
 * ```
 */
export function saveProject(project: Project, changes: ProjectChanges = {}): Promise<SaveResult> {
  return inLockedTurn(project.dir, project.fileSystem, () => saveNow(project, changes));
}

/**
 * Saves the project now: what `saveProject` does in its turn. Nothing waits between the last look
 * at what `read` lacks, `takenModel`, the record of earlier changes and the stamps, so no edit comes
 * between them.
 */
async function saveNow(project: Project, changes: ProjectChanges): Promise<SaveResult> {
  const { files, fileSystem } = project;
  const leftovers = await leftoversToRemove(project, changes.removeLeftovers);
  const { imageSource, looksOutside } = changes;
  const read = readAhead({ project, imageSource, looksOutside });
  // An edit during a wait can ask for another file, or change one already read, so each look starts
  // from the project as it is then.
  for (let lacks = lacking(project, changes, read); lacks;) {
    await read.files.bring(lacks.files);
    await read.images.bring(lacks.images);
    lacks = lacking(project, changes, read);
  }
  const model = { ...takenModel(project, changes, read), leftovers };
  // The files that a call such as `copySection` wrote straight into the files in memory go first.
  const earlier = fileSystem ? changedSteps(files) : [];
  const stamps = stampsNow(files);
  try {
    const { result, steps, stamped } = await plannedSave(project, model);
    const all = [...earlier, ...steps];
    if (fileSystem) {
      await refuseLeavingWrites(
        fileSystem,
        project.dir,
        all.map((step) => (step.kind === 'removeFolder' ? step.folder : step.file)),
      );
    }
    await changes.beforeWrite?.();
    if (fileSystem) {
      await refuseChangedFiles(project.dir, fileSystem, files, steps, earlier);
    }
    await makeSteps(files, fileSystem, all, stamps);
    takeSaved(project, model, stamped);
    return result;
  } catch (failed) {
    // The files keep the record of those writes, so the next save writes each one again.
    await keepSteps(files, earlier, stamps);
    throw failed;
  }
}

/** A format as a save writes it: its model, and the file that takes it. */
interface SavedFormat {
  format: FoundFormat;
  file: string;
}

/** All that a save takes from the model and the changes, which no later edit reaches. */
interface TakenModel {
  now: Date;
  /** Each file whose content changes, but for those of the snapshots. */
  changed: [string, SavedFile][];
  snapshots: SnapshotChange[];
  /** The items that the binder no longer has. */
  gone: BinderItem[];
  /** What writes cut short left, which goes first. */
  leftovers: string[];
  records: SaveResult['records'];
  formats: SavedFormat[];
  /** The new stamps of the items whose documents changed. */
  itemStamps: Map<BinderItem, string>;
  /** The project file with its new stamps. None where nothing asks for a write of it. */
  stamped: StampedScrivx | undefined;
  /** Whether the model's project file differs from the one on the disk. */
  differs: boolean;
}

/** The project's compile settings file. */
const compileSettingsFile = (dir: string) => path.join(dir, 'Settings', 'compile.xml');

/** The files that a save compares with the model alone, there or not, for any change. */
function modelFiles(project: Project, changes: ProjectChanges): string[] {
  const { dir, file, compileSettings } = project;
  const { formats = [], removedFormats = [] } = changes;
  return [
    file,
    ...documentFilesCompared(project, changes),
    ...formats.flatMap((format) => [
      format.file,
      ...(format.renamedFrom === undefined ? [] : [format.renamedFrom]),
    ]),
    ...removedFormats.map((format) => format.file),
    stylesFilePath(dir),
    preferencesPath(dir),
    ...(compileSettings ? [compileSettingsFile(dir)] : []),
  ];
}

/** The items that a save takes out, and whether it repairs the checksums. */
const repairsOf = (
  project: Project,
  saved: BinderItem[],
  { repairChecksums = false }: ProjectChanges,
): ChecksumRepairs => ({
  takenOut: takenOutItems(project.binder, saved),
  repair: repairChecksums,
});

/**
 * What to ask before the project can be taken as it is now: for each file that the save compares,
 * and whether each linked image is there. The project file says which of Scrivener's records change,
 * and the checksums say which files a repair compares, so each step comes after the one before it.
 * None once `read` holds all of it.
 */
function lacking(
  project: Project,
  changes: ProjectChanges,
  { files, images }: ReadAhead,
): { files: string[]; images: string[] } | undefined {
  const first = files.missing(modelFiles(project, changes));
  if (first.length > 0) {
    return { files: first, images: [] };
  }
  const { binder } = savedScrivx(project.file, files.get(project.file));
  const repairs = repairsOf(project, binder, changes);
  const records = files.missing(recordsCompared(project, binder, changes, repairs));
  if (records.length > 0) {
    return { files: records, images: [] };
  }
  const last = {
    files: files.missing(repairsCompared(project, repairs, files)),
    images: images.missing(imagesLinked(project, changes)),
  };
  return last.files.length + last.images.length > 0 ? last : undefined;
}

/**
 * Takes all that a save writes from the model and the changes, at once, and compares it with the
 * files that `read` holds. It waits for nothing, and writes nothing.
 */
function takenModel(
  project: Project,
  changes: ProjectChanges,
  read: ReadAhead,
): Omit<TakenModel, 'leftovers'> {
  const { files } = read;
  const now = changes.now ?? project.newFrom?.now ?? new Date();
  const saved = savedScrivx(project.file, files.get(project.file));
  const repairs = repairsOf(project, saved.binder, changes);
  // The model takes the items' new stamps only once the files are written, as it takes the
  // project's.
  const itemStamps = new Map<BinderItem, string>();
  const toSave = new Map<string, SavedFile>();
  const fontOf = projectFont(project.dir, files.get(preferencesPath(project.dir)));
  const { recorded, snapshots } = addDocuments(
    { project, read: files, fontOf },
    changes,
    now,
    toSave,
    itemStamps,
  );
  const linkedFrom = { project, imageSource: changes.imageSource };
  const records = addRecords(linkedFrom, saved.binder, recorded, toSave, repairs, read);
  const formats = addFormats(changes, files, toSave);
  const styles = stylesFilePath(project.dir);
  const stylesNow = stylesAsWritten(project, styles, files.get(styles), fontOf);
  // A project with no styles file, and no styles, stays without one.
  const noStyles = stylesNow === undefined && project.styles.length === 0;
  const stylesNew = noStyles ? undefined : writeStyles(project, fontOf);
  toSave.set(styles, { content: stylesNew, current: stylesNow });
  const settings = compileSettingsFile(project.dir);
  if (project.compileSettings) {
    toSave.set(settings, {
      content: compileSettingsXml(project.compileSettings),
      current: asWritten(settings, files.get(settings), compileXml),
    });
  }
  const changed = [...toSave].filter(([, { content, current }]) => content !== current);
  // Only compile settings that change lose what their read did not know.
  if (changed.some(([file]) => file === settings)) {
    refuseUnknown('the compile settings', project.unsupported.compileSettings);
  }
  const differs = changed.length > 0 || saved.written !== writeScrivx(project);
  // The snapshots' files are not read here, so whether their texts change them is not known.
  const stamped =
    differs || snapshots.length > 0
      ? stampedScrivx(project, { now, keepStamps: changes.keepStamps, itemStamps })
      : undefined;
  return {
    now,
    changed,
    snapshots,
    gone: repairs.takenOut,
    records,
    formats,
    itemStamps,
    stamped,
    differs,
  };
}

/** Adds the files of the formats that the changes save and remove. Gives those it saves. */
function addFormats(
  { formats = [], removedFormats = [] }: ProjectChanges,
  read: ReadAhead['files'],
  files: Map<string, SavedFile>,
): SavedFormat[] {
  const removeFormat = (file: string) =>
    files.set(file, { content: undefined, current: asWritten(file, read.get(file), scrformat) });
  for (const format of formats) {
    // The old file goes first: a name that differs only in case may be the same file.
    if (format.renamedFrom !== undefined) {
      removeFormat(format.renamedFrom);
    }
    const bytes = read.get(format.file);
    const current = contentIn(format.file, bytes);
    const content = writeFormat(format);
    // A file that holds the same format in another spelling stays as it is.
    const isHeld =
      bytes !== undefined &&
      writeScrformat(modelIn(format.file, bytes, scrformat)) === writeScrformat(format.model);
    files.set(format.file, { content: isHeld ? current : content, current });
  }
  for (const { file } of removedFormats) {
    removeFormat(file);
  }
  return formats.map((format) => ({ format, file: format.file }));
}

/** A save made in memory: what it did, its steps, and the project file it writes, if it does. */
interface PlannedSave {
  result: SaveResult;
  steps: FileStep[];
  stamped: StampedScrivx | undefined;
}

/**
 * Makes a save of the model taken: every file, its removals, and the steps that write them. It reads
 * the snapshots' files here, and nothing more of the model. It writes nothing.
 */
async function plannedSave(project: Project, model: TakenModel): Promise<PlannedSave> {
  const snapshots = (await snapshotChanges(project, model.snapshots, model.now)).filter(
    ([, { content, current }]) => content !== current,
  );
  const taken = await takenOut(project, model.gone);
  const stamped = model.differs || snapshots.length > 0 ? model.stamped : undefined;
  // The snapshots go first, so that a save cut short never loses the text that one is to keep.
  const changed = [...snapshots, ...model.changed];
  if (stamped) {
    refuseUnknown('the project file', project.unsupported.scrivx);
    changed.push([project.file, { content: stamped.scrivx, current: undefined }]);
  }
  const steps: FileStep[] = [
    ...model.leftovers.map((file): FileStep => ({ kind: 'remove', file })),
    ...stepsInOrder(changed),
  ];
  steps.push(...takenOutSteps(taken));
  const result: SaveResult = {
    written: filesOf(steps, 'write'),
    removed: filesOf(steps, 'remove'),
    warnings: [...taken.warnings],
    records: model.records,
  };
  if (changedAny(result) && (await scrivenerMayHaveIt(project))) {
    result.warnings.push(OPEN_IN_SCRIVENER);
  }
  return { result, steps, stamped };
}

/**
 * Gives the model what a save wrote: the project's and each item's new stamps, and its formats'
 * names. A format that an edit renamed during the save now comes from the file that the save wrote.
 */
function takeSaved(
  project: Project,
  { formats, itemStamps }: TakenModel,
  stamped: StampedScrivx | undefined,
): void {
  if (stamped) {
    Object.assign(project, stamped.stamps);
    for (const [item, modified] of itemStamps) {
      item.modified = modified;
    }
    keepWritten(stamped);
  }
  for (const { format, file } of formats) {
    if (format.file === file) {
      delete format.renamedFrom;
    } else {
      format.renamedFrom = file;
    }
  }
}
