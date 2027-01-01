/**
 * The files that the Source step's `ignore` setting leaves out of the intake: the files the
 * project doesn't own. A file that the project's compile writes is the project's, so it comes in
 * whatever pattern matches it.
 */
import * as path from 'pathe';
import { comparedFiles } from '../compile/compared-files.ts';
import type { FileReads } from '../project/file-reads.ts';
import { markdownFiles } from './markdown-files.ts';
import type { FolderClassification } from './classify-folder.ts';
import type { ClassifiedSource } from './classified-source.ts';

/**
 * The files that a classification's `ignore` setting leaves out, by their paths from the folder
 * that `classifyFolder` read, without the rest of the classification, and the model that read
 * them. The intake takes in no such file, unless the model's compile writes it, and applies no
 * classification to the files it takes in.
 */
export type IgnoredFiles = Pick<FolderClassification, 'ignored'> & Pick<ClassifiedSource, 'model'>;

/** What the intake knows of the files it leaves out. */
interface Leaving {
  /** The folder that the paths start from. */
  root: string;
  /** The paths of the files that the `ignore` setting leaves out. */
  ignored: ReadonlySet<string>;
  /** The paths of the files that are not in UTF-8. */
  unread: ReadonlySet<string>;
  /** The paths of the files that the project's compile writes now. */
  held: ReadonlySet<string>;
}

/** The classification that the intake applies, where it has one. */
export const classifiedOf = (given: ClassifiedSource | IgnoredFiles | undefined) =>
  given !== undefined && 'classification' in given ? given : undefined;

/** The files that a classification could not read, by their paths from the folder. */
export const unreadOf = (given: Pick<FolderClassification, 'unread'> | undefined): Set<string> =>
  new Set(given?.unread?.map(({ file }) => file));

/** Each file that is not in UTF-8, in words. */
export const unreadLines = ({ unread = [] }: Pick<FolderClassification, 'unread'>): string[] =>
  unread.map(
    ({ file, why }) =>
      `${file}: the file stays out, since ${why}. Save it in UTF-8, then take it in again.`,
  );

/** The files that the intake leaves out, by their paths from the folder that was classified. */
export function ignoredOf(given: ClassifiedSource | IgnoredFiles | undefined): readonly string[] {
  if (given === undefined) {
    return [];
  }
  return ('classification' in given ? given.classification.ignored : given.ignored) ?? [];
}

/** The paths, from the folder, of the files that the project's compile writes now. */
export async function heldNames(
  source: Pick<ClassifiedSource, 'model' | 'held'> | undefined,
  field: string | undefined,
): Promise<ReadonlySet<string>> {
  if (source === undefined || field === undefined) {
    return new Set();
  }
  if (source.held !== undefined) {
    return source.held;
  }
  const { files } = await comparedFiles(source.model, field);
  return new Set(files.map(({ name }) => name));
}

/**
 * The Markdown files under a folder that come in, by their paths from the root: each one but those
 * that the `ignore` setting leaves out and that the project's compile does not write, and each that
 * is not in UTF-8.
 */
export async function filesComingIn(
  reads: FileReads,
  { root, ignored, unread, held }: Leaving,
  folder: string,
): Promise<string[]> {
  const found = await markdownFiles(reads, folder);
  const inside = found.map((file) => path.relative(root, file));
  return inside.filter((file) => !unread.has(file) && (!ignored.has(file) || held.has(file)));
}
