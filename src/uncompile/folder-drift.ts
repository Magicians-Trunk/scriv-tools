/**
 * A cheap answer to whether the compiled files hold changes to bring back, and in how many files. It
 * keeps the compile of the last commit and what it saw of each file, so a later look reads only the
 * files that changed. Where a file is not as the last commit's compile wrote it, the change set says
 * whether it differs. That answer holds until such a file or the project changes. A look writes nothing.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { openRepository } from '@magicians/git-repository';
import { endedFile } from '../compile/plain-file.ts';
import { outsideFormat } from '../compile/take-in.ts';
import { movedFiles } from '../git/moved-files.ts';
import { committedProject, lastCommitOf } from '../git/committed-project.ts';
import { targetFileField } from '../compile/target-file.ts';
import { markdownFiles } from '../markdown/markdown-files.ts';
import { inRun } from '../markdown/run-reads.ts';
import type { FoundAs } from '../project/unread-files.ts';
import { isFolderThere, isThere } from '../project/file-reads.ts';
import { utf8Text } from '../project/files.ts';
import { FILES_AT_ONCE, filesFoundIn, wholeFolder } from '../project/open-project.ts';
import { NoRepositoryError, NotCommittedError } from '../project/project-path.ts';
import type { ChangedFile } from './changed-files.ts';
import { hasNoneOf, whyNoFiles } from './files-there.ts';
import type { WhyNoFiles } from './files-there.ts';
import { filesToBringBack } from './files-to-bring-back.ts';
import { lastCompile, projectNow } from './uncompile-models.ts';
import type { LastCompile, UncompileFiles } from './uncompile-models.ts';

/** What a look saw of one compiled file. */
export interface SeenFile {
  /** The size and the times that the disk gave for it, which tell whether it changed since. */
  found: FoundAs;
  /** When it was read. */
  readAt: number;
  /** Its text, where that differs from the compile of the last commit. */
  text?: string;
}

/** A compile format outside the project, as it was when the last commit compiled. */
export interface OutsideFormat extends Omit<SeenFile, 'text'> {
  /** The full path of the format's file. */
  file: string;
}

/** The compile of the last commit, as a look keeps it. */
export interface LastTexts {
  /** The project at the last commit, with what its compile wrote. */
  compile: LastCompile;
  /** The text of each compiled file. */
  texts: ReadonlyMap<string, string>;
  /** The text of each Markdown file that only a tool makes. */
  made: ReadonlyMap<string, string>;
  /** The format that it goes by, where that is outside the project and the commit does not hold it. */
  format?: OutsideFormat | undefined;
}

/** What the project's files are at one time. */
export interface ProjectState {
  /** Each file, with its size and its time. */
  files: string;
  /** When the look at them started. */
  readAt: number;
  /** The latest time of a file. */
  changedAt: number;
}

/** What the change set said of the files, as a look keeps it. */
export interface FoundDrift {
  /** The project as the change set read it. */
  project: ProjectState;
  /** Each file that is not as the last commit's compile wrote it, with its text, or none for one that went. */
  apart: ReadonlyMap<string, string | undefined>;
  /** Those that differ, each with its changes. */
  changed: ChangedFile[];
}

/** What a look keeps for the next one. It holds for one project, output and choice of a compile. */
export interface KeptDrift {
  /** The last commit, and what the caller asked for. */
  key: string;
  /** The compile of the last commit, so that the next look makes none. */
  last: LastTexts;
  /** What the look saw of each compiled file, by its path, so that the next reads only those that changed. */
  seen: ReadonlyMap<string, SeenFile>;
  /** What the change set said last, where a look asked it. */
  found?: FoundDrift | undefined;
}

/** Whether the compiled files hold changes to bring back. */
export type FolderDrift =
  | {
      /**
       * `no-repository`: the project or the output is in no git repository. `not-committed`: no commit
       * holds the project. Nothing says what the compiled files were, so there is no answer.
       */
      state: 'no-repository' | 'not-committed';
    }
  | {
      /**
       * The folder is not there, or holds none of the files that the last commit's compile wrote. So it
       * is no folder of the compiled files, and says nothing of a page.
       */
      state: 'no-files';
      /** Why it holds none. */
      why: WhyNoFiles;
      /** What to give the next look. None where the folder is not there. */
      kept?: KeptDrift;
    }
  | {
      /** The look compared the files with the last commit's compile. */
      state: 'compared';
      /**
       * Each file that differs, by its path: one in which the uncompile has a change to bring in or to
       * keep out, and one that the project then compiles otherwise than. A file that moved counts once,
       * by its new path.
       */
      files: string[];
      /** The same files in the same order, each with its changes. */
      changed: ChangedFile[];
      /** What to give the next look. */
      kept: KeptDrift;
    };

/** How a look goes. */
export interface DriftLook {
  /** Stops the look, which then rejects with the signal's reason. */
  stop?: AbortSignal;
  /**
   * What the last look kept. With none, the look compiles the last commit again. Leave it out after a
   * change to a tool of the compile that no commit holds.
   */
  kept?: KeptDrift | undefined;
}

/** How close, in milliseconds, a write and a read can be with one modified time: FAT's step of 2 s. */
const TIME_STEP = 2000;

/** Whether a file still is as a look saw it. A write soon after a read can keep the file's time. */
const isAsSeen = (now: FoundAs, { found, readAt }: Pick<SeenFile, 'found' | 'readAt'>) =>
  now.size === found.size && now.mtimeMs === found.mtimeMs && now.mtimeMs < readAt - TIME_STEP;

/**
 * A file system whose each call stops once the signal does, for as long as `isLooking`. What a look
 * keeps reads through it later, when the signal says nothing of the look that reads.
 */
const stopping = (fileSystem: FileCalls, stop: AbortSignal, isLooking: () => boolean): FileCalls =>
  new Proxy(fileSystem, {
    get(calls, name) {
      if (isLooking()) {
        stop.throwIfAborted();
      }
      return Reflect.get(calls, name);
    },
  });

/** The text of each file, without what an editor changes on its own. */
const plainFiles = (files: ReadonlyMap<string, string>) =>
  new Map([...files].map(([file, text]) => [file, endedFile(text)]));

/** What a file is now, or none where it is not there. */
async function foundNow(fileSystem: FileCalls, file: string): Promise<FoundAs | undefined> {
  if (!(await isThere(fileSystem, file))) {
    return undefined;
  }
  const { size, mtimeMs } = await fileSystem.stat(file);
  return { size, mtimeMs };
}

/** The compile of the last commit, for a look that has none. */
async function lastTexts(given: UncompileFiles): Promise<LastTexts> {
  const readAt = Date.now();
  const { read } = await projectNow(given);
  const file = outsideFormat(read.project, given.asked);
  const found = file === undefined ? undefined : await foundNow(given.fileSystem, file);
  const compile = await lastCompile(given, read);
  const { texts, whole, holdsFormat } = compile;
  return {
    compile,
    texts: plainFiles(texts),
    made: plainFiles(whole?.made ?? new Map()),
    ...(holdsFormat ? {} : { format: { file: file!, found: found!, readAt } }),
  };
}

/** Whether the compile of the last commit still holds: the format that no commit holds is the same. */
async function isLastNow(fileSystem: FileCalls, { format }: LastTexts): Promise<boolean> {
  if (format === undefined) {
    return true;
  }
  const now = await foundNow(fileSystem, format.file);
  return now !== undefined && isAsSeen(now, format);
}

/** Looks at one file, and reads it where it is not as the last look saw it. */
async function seenFile(
  fileSystem: FileCalls,
  file: string,
  { texts, made }: LastTexts,
  before: SeenFile | undefined,
): Promise<SeenFile | undefined> {
  const found = await foundNow(fileSystem, file);
  if (found === undefined) {
    return undefined;
  }
  if (before !== undefined && isAsSeen(found, before)) {
    return before;
  }
  const readAt = Date.now();
  const text = endedFile(utf8Text(await fileSystem.readFile(file)).text);
  const written = texts.get(file) ?? made.get(file);
  return { found, readAt, ...(text === written ? {} : { text }) };
}

/** What the output holds now of the compiled files and of the other Markdown files beside them. */
async function seenFiles(
  { fileSystem, output }: UncompileFiles,
  last: LastTexts,
  before: ReadonlyMap<string, SeenFile> | undefined,
): Promise<Map<string, SeenFile>> {
  const listed = (await isFolderThere(fileSystem, output))
    ? await markdownFiles(fileSystem, output)
    : [];
  const files = [...new Set([...last.texts.keys(), ...listed])];
  const seen = new Map<string, SeenFile>();
  for (let at = 0; at < files.length; at += FILES_AT_ONCE) {
    const some = files.slice(at, at + FILES_AT_ONCE);
    const looks = await Promise.all(
      some.map((file) => seenFile(fileSystem, file, last, before?.get(file))),
    );
    for (const [place, look] of looks.entries()) {
      if (look !== undefined) {
        seen.set(some[place]!, look);
      }
    }
  }
  return seen;
}

/** What the files of the project are now, and those outside it that its compile and git's index give. */
async function projectState(
  { fileSystem, order, asked }: UncompileFiles,
  dir: string,
  index: string,
): Promise<ProjectState> {
  const readAt = Date.now();
  const found = [...(await filesFoundIn(fileSystem, dir))];
  const format = outsideFormat({ dir }, asked);
  for (const file of [...order.files, ...(format === undefined ? [] : [format]), index]) {
    if (await isFolderThere(fileSystem, file)) {
      found.push(...(await filesFoundIn(fileSystem, file)));
      continue;
    }
    const as = await foundNow(fileSystem, file);
    if (as !== undefined) {
      found.push([file, as]);
    }
  }
  const changedAt = found.reduce((latest, [, { mtimeMs }]) => Math.max(latest, mtimeMs), 0);
  return { files: JSON.stringify(found), readAt, changedAt };
}

/** Whether the project is still as it was. A write soon after that look can keep a file's time. */
const isSameProject = (was: ProjectState, now: ProjectState) =>
  was.files === now.files && was.changedAt < was.readAt - TIME_STEP;

/** Whether two looks found the same files apart from the last commit's compile, with the same text. */
const isSameApart = (was: FoundDrift['apart'], now: FoundDrift['apart']) =>
  was.size === now.size &&
  [...now].every(([file, text]) => was.has(file) && was.get(file) === text);

/** The git index of the output, which says what moved. */
async function indexOf({ fileSystem, output }: UncompileFiles): Promise<string> {
  const folder = (await isFolderThere(fileSystem, output)) ? output : path.dirname(output);
  const repository = await openRepository(folder, fileSystem);
  if (repository === undefined) {
    throw new NoRepositoryError(folder);
  }
  return path.join(repository.gitdir, 'index');
}

/**
 * Whether the output is to be the folder of a compile to many files, and no folder is there. The compile of the
 * last commit has nothing to say of it, so none runs.
 *
 * @throws {@link NotCommittedError} When no commit holds the project.
 */
async function isFolderGone({ fileSystem, output, project }: UncompileFiles): Promise<boolean> {
  return (
    !(await isFolderThere(fileSystem, output)) &&
    targetFileField(await committedProject(project, [], fileSystem)) !== undefined
  );
}

/** Whether the output is the folder of a compile to many files, and holds none of them. */
async function isNoFolder(given: UncompileFiles, { texts, compile }: LastTexts): Promise<boolean> {
  const { fileSystem, output } = given;
  const { committed, options } = compile;
  return (
    !texts.has(output) &&
    (await hasNoneOf({
      output,
      texts,
      reads: fileSystem,
      moves: () => movedFiles(output, committed.order?.source?.movedFiles, fileSystem),
      now: async () => ({ model: (await projectNow(given)).read, options }),
    }))
  );
}

/** Looks at the files, as `folderDrift` does, where git holds the project. */
async function compared(
  given: UncompileFiles,
  before: KeptDrift | undefined,
): Promise<Extract<FolderDrift, { state: 'compared' | 'no-files' }>> {
  const { fileSystem, output, asked, options } = given;
  const folder = await wholeFolder(path.resolve(given.project), fileSystem);
  const index = await indexOf(given);
  const commit = await lastCommitOf(path.dirname(folder), fileSystem);
  const key = JSON.stringify([commit, folder, output, asked, options]);
  if (await isFolderGone(given)) {
    return { state: 'no-files', why: 'no-folder' };
  }
  const isKept = before?.key === key && (await isLastNow(fileSystem, before.last));
  const kept = isKept ? before : undefined;
  const last = kept?.last ?? (await lastTexts(given));
  const seen = await seenFiles(given, last, kept?.seen);
  if (await isNoFolder(given, last)) {
    const why = await whyNoFiles(fileSystem, output);
    return { state: 'no-files', why, kept: { key, last, seen, found: kept?.found } };
  }
  const apart = new Map<string, string | undefined>([
    ...[...seen].flatMap(([file, { text }]) => (text === undefined ? [] : [[file, text] as const])),
    ...[...last.texts.keys()]
      .filter((file) => !seen.has(file))
      .map((file) => [file, undefined] as const),
  ]);
  if (apart.size === 0) {
    return {
      state: 'compared',
      files: [],
      changed: [],
      kept: { key, last, seen, found: kept?.found },
    };
  }
  const project = await projectState(given, folder, index);
  const known = kept?.found;
  const isKnown =
    known !== undefined && isSameProject(known.project, project) && isSameApart(known.apart, apart);
  const found = isKnown
    ? known
    : { project, apart, changed: await filesToBringBack(given, last.compile, [...apart.keys()]) };
  const { changed } = found;
  const files = changed.map(({ file }) => file);
  return { state: 'compared', files, changed, kept: { key, last, seen, found } };
}

/**
 * Whether the compiled files hold changes to bring back, and which files do. The first look compiles
 * the project as git last committed it. A later look, with what the last one kept, reads only the
 * files that changed since. It writes nothing.
 *
 * @param given - The project, its compiled files, and the file system that holds them.
 * @param look - What the last look kept, and a signal that stops this one.
 * @returns The files that differ, or why nothing says so.
 * @throws {@link ProjectNotFoundError} When the project is not there.
 * @throws {@link OtherChoiceError} When another format or file type wrote the compiled files.
 * @throws The signal's reason, where it stops the look.
 * @example
 * ```ts
 * const drift = await folderDrift({ project, output, fileSystem, order }, { kept, stop });
 * if (drift.state === 'compared') {
 *   console.log(`${drift.files.length} files differ`);
 *   kept = drift.kept;
 * }
 * ```
 */
export async function folderDrift(
  given: UncompileFiles,
  { stop, kept }: DriftLook = {},
): Promise<FolderDrift> {
  let isLooking = true;
  const fileSystem = stop ? stopping(given.fileSystem, stop, () => isLooking) : given.fileSystem;
  try {
    return await inRun(() => compared({ ...given, fileSystem }, kept));
  } catch (error) {
    // A read that the signal stopped can come wrapped in an error of its own.
    stop?.throwIfAborted();
    if (error instanceof NoRepositoryError) {
      return { state: 'no-repository' };
    }
    if (error instanceof NotCommittedError) {
      return { state: 'not-committed' };
    }
    throw error;
  } finally {
    isLooking = false;
  }
}
