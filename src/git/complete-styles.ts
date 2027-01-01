/**
 * The styles that a merge in git leaves out of a project's list, where git runs no merge driver for it:
 * only one branch changed the list, and a page of another one uses a style that it lacks.
 */
import * as path from 'pathe';
import { listFiles } from 'isomorphic-git';
import { at } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import { pageFiles } from '../compare/page-merge.ts';
import type { Page } from '../compare/page-merge.ts';
import { sharedNames, withStylesUsed } from '../compare/styles-merge.ts';
import type { MergedStyles, StyleNameConflict } from '../compare/styles-merge.ts';
import { DOCUMENT_PARTS, projectDocuments } from '../document/document.ts';
import { usedStyleIds } from '../edit/used-styles.ts';
import { latin1Text, sameBytes } from '../project/files.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { projectFont } from '../project/project-fonts.ts';
import { stylesFilePath, stylesText } from '../project/project-styles.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { preferencesPath } from '../rtf/plain-look.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { itemFileAt } from '../project/item-folders.ts';
import { afterWriting } from '../project/project-busy.ts';
import { holdProjects } from '../project/project-lock.ts';
import { stageFile } from './git-cli.ts';
import { fileAt, namedCommits } from './page-driver.ts';
import type { Environment } from './page-driver.ts';
import { itemsAt, readList } from './styles-driver.ts';

/** Nothing, for a file that the worktree does not have. Throws any other error. */
function notInWorktree(error: unknown): undefined {
  if (Reflect.get(Object(error), 'code') !== 'ENOENT') {
    throw error;
  }
  return undefined;
}

/** The bytes of a file in the worktree, or none where it has no such file. */
const inWorktree = ({ fs, top }: Repository, file: string): Promise<Uint8Array | undefined> =>
  fs.promises.readFile(path.join(top, file)).catch(notInWorktree);

/** A merge in progress. */
export interface MergeInWorktree {
  repository: Repository;
  /** The commits that the merge joins, ours first. */
  commits: readonly string[];
  /** The files that the merge left in conflict, from the top of the repository. */
  conflicted: ReadonlySet<string>;
}

/** The IDs of the styles that one version of a page uses, where its list names one of `styles`. */
async function usedOnPage(
  page: Page,
  read: (file: string) => Promise<Uint8Array | undefined>,
  styles: MergedStyles['removed'],
): Promise<string[]> {
  const held: [string, Uint8Array][] = [];
  const [, list = ''] = pageFiles(page);
  const ids = latin1Text((await read(list)) ?? new Uint8Array()).split(',');
  if (!ids.some((id) => styles.has(id))) {
    return [];
  }
  for (const file of pageFiles(page)) {
    const bytes = await read(file);
    if (bytes !== undefined) {
      held.push([file, bytes]);
    }
  }
  const documents = projectDocuments(page.dir, memoryFiles(held));
  return usedStyleIds(await documents.promises.text(page.id, page.part));
}

/**
 * The IDs of the styles that a project's merged pages use, of the pages that name one of `styles`. A
 * page in conflict can end as another commit has it too, so it uses the styles of each.
 */
async function usedInWorktree(
  { repository, commits, conflicted }: MergeInWorktree,
  dir: string,
  styles: MergedStyles['removed'],
): Promise<Set<string>> {
  const used = new Set<string>();
  const items = new Set<string>();
  for (const commit of commits) {
    (await itemsAt(repository, commit, dir)).forEach((id) => items.add(id));
  }
  for (const id of items) {
    for (const part of DOCUMENT_PARTS) {
      const page: Page = { dir, id, part };
      const ids = await usedOnPage(page, (file) => inWorktree(repository, file), styles);
      const isOpen = pageFiles(page).some((file) => conflicted.has(file));
      for (const commit of isOpen ? commits.slice(1) : []) {
        const there = (file: string) => fileAt(repository, commit, file);
        ids.push(...(await usedOnPage(page, there, styles)));
      }
      ids.forEach((style) => used.add(style));
    }
  }
  return used;
}

/** A list of styles with those that it lacked, and the styles that share a name in it. */
interface WholeStyles {
  /** The text of the list, where it lacked a style. */
  text?: string;
  /** The styles that share a name now. */
  conflicts: StyleNameConflict[];
}

/**
 * The list of styles of the project `dir` with each style that a page in the worktree uses and the list
 * lacks, and the styles that share a name in it. Nothing where the commits have one list.
 */
async function wholeStyles(merge: MergeInWorktree, dir: string): Promise<WholeStyles | undefined> {
  const { repository, commits } = merge;
  const file = stylesFilePath(dir);
  const held: Uint8Array[] = [];
  for (const commit of commits) {
    held.push((await fileAt(repository, commit, file)) ?? new Uint8Array());
  }
  if (held.every((bytes) => sameBytes(bytes, held[0]))) {
    return undefined;
  }
  const unread = newUnread();
  const merged = (await inWorktree(repository, file)) ?? new Uint8Array();
  const styles = await readList(dir, merged, unread);
  const lists: ProjectStyle[][] = [];
  for (const bytes of held) {
    lists.push(await readList(dir, bytes, unread));
  }
  const kept = new Set(styles.map(({ id }) => id));
  const lacking = lists.flat().filter(({ id }) => !kept.has(id));
  const removed = new Map(lacking.map((style) => [style.id, style]));
  const used = removed.size > 0 ? await usedInWorktree(merge, dir, removed) : new Set<string>();
  const whole = withStylesUsed({ styles, removed }, lists, used);
  const conflicts = sharedNames(whole, lists);
  if (whole.length === styles.length) {
    return { conflicts };
  }
  // The settings of ours, since those in the worktree can be in conflict.
  const settings = await fileAt(repository, commits[0]!, preferencesPath(dir));
  return { text: stylesText(whole, unread, projectFont(dir, settings)), conflicts };
}

/** A list of styles that a merge completed, or in which styles share a name. */
export interface CompletedList {
  /** The path of the list, from the top of the repository. */
  file: string;
  /** Whether the completion wrote the list and staged it. */
  written: boolean;
  /** The styles that share a name now. */
  conflicts: StyleNameConflict[];
}

/** Completes the list of one project, as {@link completeStyles} does. Gives none where it has nothing to say of it. */
async function completeList(merge: MergeInWorktree, dir: string): Promise<CompletedList[]> {
  const { repository, conflicted } = merge;
  const file = stylesFilePath(dir);
  const whole = conflicted.has(file) ? undefined : await wholeStyles(merge, dir);
  if (whole === undefined) {
    return [];
  }
  const { text, conflicts } = whole;
  if (text !== undefined) {
    await repository.fs.promises.writeFile(path.join(repository.top, file), text);
    const staged = await stageFile(repository.top, file);
    if (!staged.ok) {
      throw new Error(`git add ${file} failed: ${staged.err.trim()}`);
    }
  }
  return text === undefined && conflicts.length === 0
    ? []
    : [{ file, written: text !== undefined, conflicts }];
}

/**
 * Gives each project's list of styles the styles that its merged pages use and it lacks, and stages
 * it into the index that git names. A merge leaves such a list where one branch removed a style, or
 * the whole list, and only a page of another one uses it: git keeps the file as the one branch has
 * it, and runs no driver. A list in conflict stays as the merge left it.
 *
 * @param merge - The merge in progress.
 * @returns Each list that it wrote, and each list in which styles share a name.
 * @throws {@link ProjectBusyError} When another process still writes one of the projects after some seconds.
 */
export async function completeStyles(merge: MergeInWorktree): Promise<CompletedList[]> {
  const { repository } = merge;
  // The projects of the merged pages, since a list that one branch deleted is in no index.
  const inProjects = (await listFiles(at(repository))).flatMap(
    (file) => itemFileAt(file)?.dir ?? [],
  );
  const completed: CompletedList[] = [];
  for (const dir of new Set(inProjects)) {
    const written = completed.filter((list) => list.written).map(({ file }) => file);
    completed.push(
      ...(await afterWriting(written, () =>
        holdProjects([path.join(repository.top, dir)], () => completeList(merge, dir)),
      )),
    );
  }
  return completed;
}

/**
 * The commits that the merge in progress takes in: those that git names in `env` for a hook, or else
 * those in its own record of the merge. None where no merge is in progress.
 */
export async function commitsTakenIn(
  { fs, gitdir }: Repository,
  env: Environment,
): Promise<string[]> {
  const named = namedCommits(env);
  if (named.length > 0) {
    return named;
  }
  const record: string | undefined = await fs.promises
    .readFile(path.join(gitdir, 'MERGE_HEAD'), 'utf8')
    .catch(notInWorktree);
  return (record ?? '').split('\n').filter((line) => line !== '');
}
