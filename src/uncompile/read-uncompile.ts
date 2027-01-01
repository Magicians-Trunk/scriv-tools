/**
 * The first step of an uncompile: the read of the project now, of its compile at the last commit,
 * and of the compiled files, with those that moved. It writes nothing.
 */
import * as path from 'pathe';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import type { WholeCompile } from '../compile/order-reader.ts';
import { plainFile } from '../compile/plain-file.ts';
import type { UncompileInput } from '../compile/uncompile-input.ts';
import type { FileCopies, FileMove } from '../git/file-likeness.ts';
import { movedFiles } from '../git/moved-files.ts';
import { stillAsRead } from '../git/still-as-read.ts';
import { markdownFiles } from '../markdown/markdown-files.ts';
import { inRun } from '../markdown/run-reads.ts';
import { isFolderThere, isThere } from '../project/file-reads.ts';
import { onlyUtf8, readTextAsync } from '../project/files.ts';
import { wholeFolder } from '../project/open-project.ts';
import { fileWraps } from './file-wraps.ts';
import type { FileWraps } from './file-wraps.ts';
import { bothModels } from './uncompile-models.ts';
import type { BothModels, LastCompile, UncompileFiles } from './uncompile-models.ts';

/** What an uncompile read, which its next steps go by. */
export interface UncompileRead {
  /** What the caller gave. */
  given: UncompileFiles;
  /** The project now and at the last commit, with the compile of the last commit. */
  models: BothModels;
  /** What the uncompile compares. */
  input: UncompileInput & {
    /** The files that git shows as moved or renamed. */
    moved: readonly FileMove[];
    /** The Markdown files that only a tool after Write makes, by their paths. */
    made: readonly string[];
  };
  /** Reads a file as it is, where `input` reads some files as the commit has them, by the record of the files. */
  readsDisk?: UncompileInput['read'];
  /** The files that moved with the same bytes as another. */
  copies: readonly FileCopies[];
  /** The files that are too large to read. */
  tooLarge: readonly string[];
  /** The Markdown files that a tool makes after the compile, and that hold other text now. */
  toolFiles: readonly string[];
  /**
   * Rejects with a `ChangedSinceReadError` where the project, a compiled file or the last commit is no
   * longer as it was read.
   */
  stopOnChanges: () => Promise<void>;
  /** The compiled files that a picked setting changes, and that only the next compile writes. */
  rewritten: ReadonlySet<string>;
  /** Joins the soft wraps of the files, which are no change. */
  wraps: FileWraps;
  /** Whether the changes went into the project in memory, which a read takes once. */
  isApplied: boolean;
  /** Runs before each comparison, so that a caller can stop between two. */
  beforeRun?: () => Promise<void>;
}

/** Says that a file that only a tool makes changed. */
export const toolFileLine = (file: string): string =>
  `${file} is a file that a tool makes after the compile, so a change to it cannot map back.`;

/** The Markdown files that a tool makes besides the compiled ones, and that hold other text now. */
async function changedToolFiles(
  whole: WholeCompile | undefined,
  read: (file: string) => Promise<string | undefined>,
): Promise<string[]> {
  const changed: string[] = [];
  for (const [file, text] of whole?.made ?? []) {
    const now = await read(file);
    if (now !== undefined && plainFile(now) !== plainFile(text)) {
      changed.push(file);
    }
  }
  return changed;
}

/** The paths of the Markdown files under the output folder now, or none where it is one file. */
async function markdownUnder(fileSystem: FileCalls, output: string): Promise<string[]> {
  return (await isFolderThere(fileSystem, output)) ? await markdownFiles(fileSystem, output) : [];
}

/** The files that the uncompile compares, with those that moved and those that only a tool makes. */
async function comparedFiles(
  models: UncompileRead['models'],
  { output, fileSystem }: UncompileFiles,
): Promise<Pick<UncompileRead, 'input' | 'wraps' | 'copies' | 'tooLarge' | 'toolFiles'>> {
  const { committed, model, whole } = models;
  const files = model.project.files.promises;
  // The one file of a compile to one file can be gone, which is a change that cannot map back.
  const folder = await isFolderThere(files, output);
  const { moved, copies, tooLarge } = await movedFiles(
    folder ? output : path.dirname(output),
    model.order?.source?.movedFiles,
    fileSystem,
  );
  const toolFiles = await changedToolFiles(whole, async (file) =>
    (await isThere(files, file)) ? await readTextAsync(files, file) : undefined,
  );
  const readFile = async (file: string) =>
    (await isThere(files, file)) ? onlyUtf8(file, await files.readFile(file)) : undefined;
  const wraps = await fileWraps(models, moved, readFile);
  const input = {
    committed,
    project: model,
    output,
    read: async (file: string) => wraps.joined(file, await readFile(file)),
    moved,
    base: (file: string) => wraps.joined(file, whole?.texts.get(file)),
    made: [...(whole?.made.keys() ?? [])],
    writeScript: whole?.writeScript,
  };
  return { input, wraps, copies, tooLarge, toolFiles };
}

/**
 * Reads what an uncompile compares: the project now, its compile as git last committed it, and the
 * compiled files, through the caller's file system. The order runs the tools of the compile, if any.
 *
 * @param given - The project, its compiled files, and the file system that holds them.
 * @returns What it read, for `uncompileChanges`.
 * @throws {@link NoRepositoryError} When the project or the output is in no git repository.
 * @throws {@link ProjectNotFoundError} When the project is not there, or no commit holds it.
 * @throws {@link OtherChoiceError} When another format or file type wrote the compiled files.
 * @example
 * ```ts
 * const read = await readUncompile({ project, output, fileSystem, order: SCRIVENER_ORDER_READER });
 * const found = await uncompileChanges(read);
 * const saved = await applyUncompile(read, found);
 * ```
 */
export async function readUncompile(given: UncompileFiles): Promise<UncompileRead> {
  return await inRun(() => readWithLast(given));
}

/** Reads what an uncompile compares, with the compile of the last commit where an earlier read has it. */
export async function readWithLast(
  given: UncompileFiles,
  before?: LastCompile,
): Promise<UncompileRead> {
  const { fileSystem, output } = given;
  const folder = await wholeFolder(path.resolve(given.project), fileSystem);
  const listed = () => markdownUnder(fileSystem, output);
  const stop = await stillAsRead(folder, listed, fileSystem);
  const models = await bothModels(given, before);
  const compared = await comparedFiles(models, given);
  const stopOnChanges = () => stop(models.held);
  return { given, models, ...compared, stopOnChanges, rewritten: new Set(), isApplied: false };
}
