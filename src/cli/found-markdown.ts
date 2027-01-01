/** The Markdown files that `item ingest` finds under its folder, without what git leaves out. */
import * as path from 'pathe';
import { UsageError } from '@magicians/command-line/errors';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { openRepository } from '@magicians/git-repository';
import { readConfig } from '@magicians/git-repository/config';
import { entryExclusions, isExcluded } from '@magicians/git-repository/excludes';
import { isMarkdownFile } from '../markdown/markdown-files.ts';
import { isFolderThere } from '../project/file-reads.ts';
import type { ReadProject } from '../project/open-project.ts';
import { brokenLinkLine, withoutBrokenLinks } from './broken-links.ts';
import type { FilesIn } from './ingest-moved-files.ts';
import { takeInFrom } from '../compile/take-in.ts';

/** Whether git leaves out an entry of a folder, by its path from there, and whether it is a folder. */
type LeftOut = (inside: string, folder: boolean) => Promise<boolean>;

/** The name of git's own folder, or of the file that a linked worktree has in its place. */
const GIT = '.git';

/** What git leaves out under a folder: nothing, where the folder is in no repository. */
async function leftOutUnder(folder: string): Promise<LeftOut> {
  const repository = await openRepository(folder);
  if (repository === undefined) {
    return async () => false;
  }
  const config = await readConfig(repository);
  const { inside } = repository;
  const excluded = entryExclusions(repository, config);
  const ignored =
    inside !== '' &&
    ((await excluded(inside, true)) || (await isExcluded(repository, config, inside)));
  if (ignored) {
    throw new UsageError(
      `git ignores the folder ${folder}, so the command takes in no file of it.`,
      ['path'],
    );
  }
  return (entry, isFolder) => excluded(inside === '' ? entry : `${inside}/${entry}`, isFolder);
}

/** Each Markdown and MDX file under a folder, by its path from there, without what git leaves out. */
async function markdownUnder(
  fileSystem: FileCalls,
  root: string,
  from: string,
  leftOut: LeftOut,
): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await fileSystem.readdir(path.join(root, from), { withFileTypes: true })) {
    const inside = path.join(from, entry.name);
    const folder = entry.isDirectory();
    const wanted = folder || isMarkdownFile(entry.name);
    if (!wanted || entry.name === GIT || (await leftOut(inside, folder))) {
      continue;
    }
    found.push(...(folder ? await markdownUnder(fileSystem, root, inside, leftOut) : [inside]));
  }
  return found;
}

/** The paths of the Markdown files under a folder now, or the single file that the source is. */
export async function markdownNow({ fileSystem }: ReadProject, source: string): Promise<string[]> {
  return (await isFolderThere(fileSystem, source))
    ? (await markdownUnder(fileSystem, source, '', await leftOutUnder(source))).map((file) =>
        path.join(source, file),
      )
    : [source];
}

/** The files that an ingest takes in. */
export interface FoundFiles extends FilesIn {
  /** Each link among them to a file that is not there, in words. */
  broken: string[];
}

/**
 * The Markdown files of a folder, or the single file that the source is. Their paths start from the
 * folder that the order keeps, which holds the source, or else from the source's own. The project's
 * files in memory take a single file in at once.
 */
export async function markdownOf(
  { files, fileSystem }: ReadProject,
  source: string,
  kept: string | undefined,
): Promise<FoundFiles> {
  if (!(await isFolderThere(fileSystem, source))) {
    await takeInFrom(files, fileSystem, source);
    const root = kept ?? path.dirname(source);
    return { root, files: [path.relative(root, source)], broken: [] };
  }
  const found = await markdownUnder(fileSystem, source, '', await leftOutUnder(source));
  if (found.length === 0) {
    throw new Error(`The command found no Markdown or MDX file to take in under ${source}.`);
  }
  const root = kept ?? source;
  const listed = found.map((file) => path.relative(root, path.join(source, file)));
  const parted = await withoutBrokenLinks(fileSystem, listed, (file) => path.join(root, file));
  return { root, files: parted.files, broken: parted.broken.map(brokenLinkLine) };
}

/**
 * Takes files of a folder into the project's files in memory, each by its path alone, so that the
 * command reads a file only when it needs it.
 */
export async function takeInUnread(
  { files, fileSystem }: ReadProject,
  { root, files: found }: FilesIn,
) {
  for (const inside of found) {
    const file = path.join(root, inside);
    const { size, mtimeMs } = await fileSystem.stat(file);
    files.takeInUnread(file, { size, mtimeMs });
  }
}
