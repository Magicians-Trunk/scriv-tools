/**
 * What the page and checksums merge drivers read from git. Git hands a merge driver the three
 * versions of one file, but a page is kept in more than one file, so the drivers read the rest
 * from git's objects: from the commits the merge joins. They never guess. Where git names no
 * commit, or a version that git handed is not the file at its commit, the file stays in conflict,
 * and the driver says why.
 */
import * as path from 'pathe';
import { Errors, findMergeBase, readBlob, readTree, resolveRef } from 'isomorphic-git';
import { at, openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import { mergeChecksumsText, pagesBothChanged } from '../compare/checksum-merge.ts';
import { mergePage, mergeRtf, pageFiles, SIDES } from '../compare/page-merge.ts';
import type { Page, Sides } from '../compare/page-merge.ts';
import type { MergeConflict } from '../compare/project-merge.ts';
import { DOCUMENT_FILES, DOCUMENT_PARTS } from '../document/document.ts';
import type { DocumentPart } from '../document/document.ts';
import { latin1Bytes, latin1Text, sameBytes } from '../project/files.ts';
import { bytesIfThere } from '../project/file-reads.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { documentFile, documentFileOf, itemFileAt, itemFolder } from '../project/item-folders.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { stylesFilePath } from '../project/project-styles.ts';
import { preferencesPath } from '../rtf/plain-look.ts';
import { bytesOf } from '../project/save-content.ts';
import { checksumKey, checksumOf } from '../project/search-index.ts';

/** A file merged by a driver: the bytes to write over ours, and what stays in conflict. */
export interface FileMerged {
  bytes: Uint8Array;
  conflicts: MergeConflict[];
  /** Whether git gives a driver another file of the page too, whose run says the same conflicts. */
  isSaidElsewhere?: boolean;
}

/**
 * The variable that `git merge` sets for a merge driver, named for the commit it merges in. A
 * rebase, cherry-pick or revert sets none, and writes `REBASE_HEAD`, `CHERRY_PICK_HEAD` or
 * `REVERT_HEAD` only once it stops, after the drivers ran.
 */
const THEIR_COMMIT = /^GITHEAD_(?<oid>[0-9a-f]{40}(?:[0-9a-f]{24})?)$/;

/** The variables of an environment, by name. */
export type Environment = Readonly<Record<string, string | undefined>>;

/** Each commit that `git merge` names for a merge driver or a hook, in the variables it sets. */
export const namedCommits = (env: Environment): string[] =>
  Object.keys(env).flatMap((name) => THEIR_COMMIT.exec(name)?.groups?.oid ?? []);

/**
 * The commit that `git merge` names for a merge driver, in the variable it sets.
 *
 * @param env - The merge driver's environment, as git sets it.
 * @returns The commit's ID, or why the driver cannot tell what it is.
 */
export function namedCommit(env: Environment): { oid: string } | { why: string } {
  const named = namedCommits(env);
  if (named.length === 0) {
    return {
      why: 'git names no commit that this merge takes in. Only git merge names one: a rebase, cherry-pick or revert gives a merge driver no record of the commit it applies.',
    };
  }
  return named.length > 1
    ? { why: 'this merge takes in more than one commit at once.' }
    : { oid: named[0]! };
}

/**
 * The commits a `git merge` joins: HEAD, `theirs`, and their merge base.
 *
 * @param repository - The repository the merge is in.
 * @param theirs - The commit the merge takes in, as git names it for the merge driver.
 * @returns The commits, or why the driver cannot tell what they are.
 */
export async function mergeCommits(
  repository: Repository,
  theirs: string,
): Promise<Sides<string> | string> {
  const ours = await resolveRef({ ...at(repository), ref: 'HEAD' });
  const bases: string[] = await findMergeBase({ ...at(repository), oids: [ours, theirs] });
  if (bases.length !== 1) {
    return bases.length === 0
      ? 'the commits this merge joins have no merge base.'
      : 'the commits this merge joins have more than one merge base, so git merges them on a base it makes itself.';
  }
  return { base: bases[0]!, ours, theirs };
}

/** Nothing, for a file that a commit does not have. Throws any other error. */
export function notInCommit(error: unknown): undefined {
  if (!(error instanceof Errors.NotFoundError)) {
    throw error;
  }
  return undefined;
}

/** The bytes of `file` at `commit`, or none where the commit has no such file. */
export const fileAt = (repository: Repository, commit: string, file: string) =>
  readBlob({ ...at(repository), oid: commit, filepath: file }).then(
    ({ blob }): Uint8Array | undefined => blob,
    notInCommit,
  );

/**
 * The commits of the merge that git is running the driver for, checked against the versions of
 * `file` that git handed the driver.
 *
 * @returns The commits, or why the driver cannot tell what they are.
 */
export async function checkedCommits(
  file: string,
  handed: Sides<Uint8Array>,
  env: Environment,
): Promise<{ repository: Repository; commits: Sides<string> } | string> {
  const named = namedCommit(env);
  if ('why' in named) {
    return named.why;
  }
  const repository = await openRepository(process.cwd());
  if (repository === undefined) {
    return 'the merge driver is not running in a git repository.';
  }
  const commits = await mergeCommits(repository, named.oid);
  if (typeof commits === 'string') {
    return commits;
  }
  for (const side of SIDES) {
    const there = (await fileAt(repository, commits[side], file)) ?? new Uint8Array();
    if (!sameBytes(there, handed[side])) {
      return `git handed the driver a version of ${side} that is not ${file} at ${commits[side]}, as in a merge on a base that git makes itself.`;
    }
  }
  return { repository, commits };
}

/**
 * Each side's files of the page `page`, and its project's styles and settings, read from git's
 * objects.
 */
export async function pageSides(
  repository: Repository,
  commits: Sides<string>,
  page: Page,
): Promise<Sides<MemoryFiles>> {
  const paths = [...pageFiles(page), stylesFilePath(page.dir), preferencesPath(page.dir)];
  const read = async (commit: string) => {
    const entries: [string, Uint8Array][] = [];
    for (const file of paths) {
      const bytes = await fileAt(repository, commit, file);
      if (bytes !== undefined) {
        entries.push([file, bytes]);
      }
    }
    return memoryFiles(entries);
  };
  return {
    base: await read(commits.base),
    ours: await read(commits.ours),
    theirs: await read(commits.theirs),
  };
}

/** The side git keeps for a file only one side changed, or none where both changed it. */
export function keptBytes({ base, ours, theirs }: Sides<Uint8Array>) {
  if (sameBytes(theirs, base) || sameBytes(theirs, ours)) {
    return ours;
  }
  return sameBytes(ours, base) ? theirs : undefined;
}

/** The first file of a page that git gives a merge driver: one that both sides have and changed. */
async function firstGiven(page: Page, sides: Sides<MemoryFiles>): Promise<string | undefined> {
  const given: string[] = [];
  for (const file of pageFiles(page)) {
    const [base = new Uint8Array(), ours, theirs] = await Promise.all(
      SIDES.map((side) => bytesIfThere(sides[side].promises, file)),
    );
    if (ours && theirs && keptBytes({ base, ours, theirs }) === undefined) {
      given.push(file);
    }
  }
  return given[0];
}

/** A conflict that names why a page could not merge. */
export const refused = (item: string, part: DocumentPart, reason: string): MergeConflict => ({
  kind: 'refused',
  item,
  part,
  reason,
});

/**
 * Merges one of the files of a page, as git hands a merge driver its three versions: the page's
 * RTF, its `.styles` or its `.comments`. The driver reads the rest of each version of the page from
 * the commits the merge joins, and writes the file as the whole merged page has it, so that the
 * page's three files fit one another. RTF in no item's folder, such as a snapshot's, merges on its
 * own.
 *
 * @param file - The file's path from the top of the repository, as git gives it, from where git
 *   runs the driver.
 * @param handed - The three versions of the file that git handed the driver.
 * @param env - The driver's environment, as git sets it.
 * @returns The file to write over ours, and what stays in conflict. Where the driver cannot tell
 *   the merge's commits, the file is ours, and a `refused` conflict says why.
 */
export async function mergePageFile(
  file: string,
  handed: Sides<Uint8Array>,
  env: Environment,
): Promise<FileMerged> {
  const kept = keptBytes(handed);
  if (kept !== undefined) {
    return { bytes: kept, conflicts: [] };
  }
  const inItem = itemFileAt(file);
  const named = inItem && documentFileOf(inItem.name);
  if (inItem === undefined || named === undefined || !DOCUMENT_FILES.includes(named.extension)) {
    if (path.extname(file) !== '.rtf') {
      const why = 'it is no RTF, style IDs or comments of an item.';
      return { bytes: handed.ours, conflicts: [refused(file, 'content', why)] };
    }
    const text = (side: keyof Sides<unknown>) => latin1Text(handed[side]);
    const merged = await mergeRtf(text('base'), text('ours'), text('theirs'), file);
    return { bytes: latin1Bytes(merged.text), conflicts: merged.conflicts };
  }
  const page: Page = { dir: inItem.dir, id: inItem.id, part: named.part };
  const found = await checkedCommits(file, handed, env);
  if (typeof found === 'string') {
    return { bytes: handed.ours, conflicts: [refused(page.id, page.part, found)] };
  }
  const sides = await pageSides(found.repository, found.commits, page);
  const merged = await mergePage(page, sides);
  const isSaidElsewhere = (await firstGiven(page, sides)) !== path.normalize(file);
  // Git runs the driver only for a file that both sides changed, so each side has it, and the
  // merged page writes it, or refuses and keeps ours.
  const content = merged.files.get(path.join(itemFolder(page.dir, page.id), inItem.name))!;
  return { bytes: bytesOf(file, content), conflicts: merged.conflicts, isSaidElsewhere };
}

/** The page whose RTF a checksum's key names, in the project's item folders at `commit`. */
async function pageOfKey(
  repository: Repository,
  commit: string,
  dir: string,
  key: string,
): Promise<Page | undefined> {
  const data = path.join(dir, 'Files', 'Data');
  const { tree } = await readTree({ ...at(repository), oid: commit, filepath: data });
  for (const { path: id, type } of tree) {
    const part = DOCUMENT_PARTS.find((each) => checksumKey(id, documentFile(each, 'rtf')) === key);
    if (type === 'tree' && part !== undefined) {
      return { dir, id, part };
    }
  }
  return undefined;
}

/**
 * The checksum of the merged RTF of each page that both sides changed, as the page merge driver
 * writes it, by the page's key, or why there is none.
 */
async function mergedSums(
  file: string,
  keys: readonly string[],
  handed: Sides<Uint8Array>,
  env: Environment,
): Promise<{ sums: Map<string, string>; refusals: MergeConflict[] }> {
  const sums = new Map<string, string>();
  const refusals: MergeConflict[] = [];
  if (keys.length === 0) {
    return { sums, refusals };
  }
  const found = await checkedCommits(file, handed, env);
  // The checksums file is `<project>/Files/Data/docs.checksum`.
  const dir = path.dirname(path.dirname(path.dirname(file)));
  for (const key of keys) {
    if (typeof found === 'string') {
      refusals.push(refused(key, 'content', found));
      continue;
    }
    const { repository, commits } = found;
    const page = await pageOfKey(repository, commits.ours, dir, key);
    if (page === undefined) {
      refusals.push(refused(key, 'content', 'ours has no item folder for this checksum.'));
      continue;
    }
    const merged = await mergePage(page, await pageSides(repository, commits, page));
    if (merged.conflicts.length > 0) {
      refusals.push(refused(page.id, page.part, 'the page itself is in conflict.'));
      continue;
    }
    // Both sides changed the page's RTF, so the merged page writes it.
    const rtf = pageFiles(page)[0]!;
    sums.set(key, checksumOf(bytesOf(rtf, merged.files.get(rtf)!)));
  }
  return { sums, refusals };
}

/**
 * Merges the `Files/Data/docs.checksum` of a project, as git hands a merge driver its three
 * versions. Where both sides changed a page's RTF, the line holds the checksum of the page as the
 * page merge driver merges it. Where that page cannot merge, the line stays as ours has it, in
 * conflict.
 *
 * @param file - The file's path from the top of the repository, as git gives it, from where git
 *   runs the driver.
 * @param handed - The three versions of the file that git handed the driver.
 * @param env - The driver's environment, as git sets it.
 * @returns The file to write over ours, and what stays in conflict.
 */
export async function mergeChecksumsFile(
  file: string,
  handed: Sides<Uint8Array>,
  env: Environment,
): Promise<FileMerged> {
  const [base, ours, theirs] = [handed.base, handed.ours, handed.theirs].map(latin1Text);
  const keys = pagesBothChanged(base!, ours!, theirs!);
  const { sums, refusals } = await mergedSums(file, keys, handed, env);
  const merged = mergeChecksumsText(base!, ours!, theirs!, sums);
  return { bytes: latin1Bytes(merged.text), conflicts: [...refusals, ...merged.conflicts] };
}
