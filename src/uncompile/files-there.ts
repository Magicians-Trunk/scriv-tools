/** Whether the output of an uncompile holds the compiled files, before it takes a missing one as gone. */
import * as path from 'pathe';
import { targetFileField } from '../compile/target-file.ts';
import type { UncompileOptions } from '../compile/uncompile.ts';
import type { MovedFiles } from '../git/moved-files.ts';
import { isMarkdownFile, markdownFiles } from '../markdown/markdown-files.ts';
import { isFolderThere, isThere } from '../project/file-reads.ts';
import type { FileReads } from '../project/file-reads.ts';
import { utf8Text } from '../project/files.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { itemsByFile } from './settled-copies.ts';
import { textPairs } from './text-pairs.ts';
import type { UncompileRead } from './read-uncompile.ts';

/** The output holds none of the files that the project compiled to, so it says nothing of their pages. */
export class NoCompiledFilesError extends Error {
  /** The folder that the uncompile read. */
  readonly output: string;

  constructor(output: string, isFolder: boolean) {
    super(
      isFolder
        ? `${output} holds none of the files that the project compiled to at the last commit, so nothing changed.`
        : `The folder ${output} is not there, so nothing changed.`,
    );
    this.name = 'NoCompiledFilesError';
    this.output = output;
  }
}

/**
 * Why a folder holds no compiled file. `no-folder`: no folder is there. `not-loaded`: a cloud drive has a
 * place for the files, and has not loaded them. `empty`: it holds no Markdown file. `others`: its Markdown
 * files are not those of the project.
 */
export type WhyNoFiles = 'no-folder' | 'not-loaded' | 'empty' | 'others';

/** The name that iCloud Drive gives a file that it has not loaded, with the file's own name in it. */
const NOT_LOADED = /^\.(.+)\.icloud$/;

/** Whether a folder, or one in it, holds a Markdown file that a cloud drive has not loaded. */
async function holdsUnloaded(reads: FileReads, folder: string): Promise<boolean> {
  for (const name of await reads.readdir(folder)) {
    const at = path.join(folder, name);
    if (
      isMarkdownFile(NOT_LOADED.exec(name)?.[1] ?? '') ||
      ((await isFolderThere(reads, at)) && (await holdsUnloaded(reads, at)))
    ) {
      return true;
    }
  }
  return false;
}

/** Why a folder that is there holds no compiled file, where it holds none. */
export async function whyNoFiles(reads: FileReads, folder: string): Promise<WhyNoFiles> {
  if (await holdsUnloaded(reads, folder)) {
    return 'not-loaded';
  }
  return (await markdownFiles(reads, folder)).length === 0 ? 'empty' : 'others';
}

/** What says whether a folder holds the files of a compile to many files. */
interface FolderNow {
  /** The folder. */
  output: string;
  /** What the compile of the last commit wrote to each file, by its path. */
  texts: ReadonlyMap<string, string>;
  /** The files that hold the folder. */
  reads: FileReads;
  /** The files that git shows as moved in the folder. */
  moves: () => Promise<Pick<MovedFiles, 'moved' | 'copies'>>;
  /** The project as it is now, with the options of its compile. */
  now: () => Promise<{ model: ScrivenerModel; options: UncompileOptions }>;
}

/** Whether one of some new Markdown files can be a compiled file: by its text, or by a new TargetFile. */
async function canBeCompiled(
  { output, texts, reads, now }: FolderNow,
  came: readonly string[],
): Promise<boolean> {
  if (came.length === 0) {
    return false;
  }
  const found = new Map<string, string>();
  for (const file of came) {
    found.set(file, utf8Text(await reads.readFile(file)).text);
  }
  const { pairs, copies } = textPairs(texts, found);
  if (pairs.length + copies.length > 0) {
    return true;
  }
  const { model, options } = await now();
  const field = targetFileField(model.project);
  const names = field === undefined ? new Map() : await itemsByFile(model, field, output, options);
  return came.some((file) => names.has(file));
}

/**
 * Whether the folder holds none of the files that the compile of the last commit wrote. A file that moved
 * in the folder counts as one of them, also where git does not know of the move, and so does a new file
 * that the project compiles to now.
 */
export async function hasNoneOf(folder: FolderNow): Promise<boolean> {
  const { output, texts, reads, moves } = folder;
  if (texts.size === 0) {
    return false;
  }
  for (const file of texts.keys()) {
    if (await isThere(reads, file)) {
      return false;
    }
  }
  const { moved, copies } = await moves();
  if ([...moved, ...copies].flatMap(({ from }) => from).some((file) => texts.has(file))) {
    return false;
  }
  // A folder with no file is none to files in memory.
  const came = (await isFolderThere(reads, output)) ? await markdownFiles(reads, output) : [];
  return !(await canBeCompiled(folder, came));
}

/**
 * Stops where the folder of a compile to many files is not there, or holds none of them.
 *
 * @param read - What `readUncompile` read.
 * @throws {@link NoCompiledFilesError} When the folder holds none.
 */
export async function stopOnNoFiles({
  given: { output, fileSystem },
  models: { held, model, options, texts },
  input: { moved },
  copies,
}: Pick<UncompileRead, 'given' | 'models' | 'input' | 'copies'>): Promise<void> {
  if (texts.has(output)) {
    return;
  }
  const isFolder = await isFolderThere(fileSystem, output);
  const folder: FolderNow = {
    output,
    texts,
    reads: held.files.promises,
    moves: async () => ({ moved: [...moved], copies: [...copies] }),
    now: async () => ({ model, options }),
  };
  if (!isFolder || (await hasNoneOf(folder))) {
    throw new NoCompiledFilesError(output, isFolder);
  }
}
