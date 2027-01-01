/**
 * What the page merge driver says of a page that stays in conflict. A page in conflict has no marks
 * in its file, so nothing in it shows that it holds one side alone: the words here do.
 */
import { readTree, resolveRef } from 'isomorphic-git';
import * as path from 'pathe';
import { at, openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import type { MergeConflict } from '../compare/project-merge.ts';
import { readScrivx } from '../compare/scrivx-merge.ts';
import type { DocumentPart } from '../document/document.ts';
import { utf8Text } from '../project/files.ts';
import { documentFileOf, itemFileAt } from '../project/item-folders.ts';
import { flatten } from '../project/project.ts';
import { fileAt, namedCommits } from './page-driver.ts';
import type { Environment } from './page-driver.ts';
import { quoted } from './shell-quote.ts';

/**
 * The commits that can name a page in conflict: the current side, then the other one, which git
 * names while it stops. The current side has no title of a page that it deleted.
 */
const NAMING = ['HEAD', 'MERGE_HEAD', 'REBASE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'];

/** The titles of the items of a project at the commit that a ref names, by their IDs. */
async function titlesAt(
  repository: Repository,
  dir: string,
  ref: string,
): Promise<Map<string, string>> {
  const oid = await resolveRef({ ...at(repository), ref });
  const { tree } = await readTree({ ...at(repository), oid, filepath: dir });
  const name = tree.find((entry) => path.extname(entry.path) === '.scrivx')?.path ?? '';
  const bytes = await fileAt(repository, oid, path.join(dir, name));
  const { binder } = readScrivx(utf8Text(bytes!).text);
  return new Map([...flatten(binder)].map((item) => [item.id, item.title ?? '']));
}

/** The title of an item at the first commit that gives one, or its ID where none does. */
async function titleAt(repository: Repository, dir: string, id: string): Promise<string> {
  for (const ref of NAMING) {
    const title = (await titlesAt(repository, dir, ref).catch(() => undefined))?.get(id);
    if (title) {
      return title;
    }
  }
  return id;
}

/**
 * The titles of the pages that some files belong to, each once, for files that git has in conflict.
 *
 * @param repository - The repository.
 * @param files - The files, by their paths from its top. One that is of no page gives no title.
 */
export async function pageTitles(
  repository: Repository,
  files: readonly string[],
): Promise<string[]> {
  const pages = new Map<string, string>();
  for (const file of files) {
    const item = itemFileAt(file);
    if (item !== undefined && documentFileOf(item.name) !== undefined) {
      const key = path.dirname(file);
      pages.set(key, pages.get(key) ?? (await titleAt(repository, item.dir, item.id)));
    }
  }
  return [...pages.values()];
}

/** What git has in its folder while it rebases, by its two ways to do so. */
const REBASING = ['rebase-merge', 'rebase-apply/rebasing'];

/** Whether git rebases in a repository. */
async function isRebasing({ fs, gitdir }: Repository): Promise<boolean> {
  const found = await Promise.all(
    REBASING.map((name) =>
      fs.promises.lstat(path.join(gitdir, name)).then(
        () => true,
        () => false,
      ),
    ),
  );
  return found.includes(true);
}

/** What the message calls each file of a page that has words of its own. */
const FILES: Record<string, { part: DocumentPart; what: string }> = {
  'content.rtf': { part: 'content', what: 'text' },
  'notes.rtf': { part: 'notes', what: 'notes' },
  'content.styles': { part: 'content', what: 'style IDs of the text' },
  'notes.styles': { part: 'notes', what: 'style IDs of the notes' },
  'content.comments': { part: 'content', what: 'text comments' },
  'notes.comments': { part: 'notes', what: 'notes comments' },
};

/** Why a page did not merge, where the driver could not try. */
const ONLY_IN_MERGE = 'scriv-tools can merge a page only in git merge';

/** Why each conflict of a page is one, each reason once. */
function reasonsOf(conflicts: readonly MergeConflict[], isMerge: boolean): string {
  const reasons = conflicts.map((conflict) => {
    if (conflict.kind === 'document' && conflict.conflict.reason === 'removed') {
      return 'one side removed what the other changed';
    }
    if (conflict.kind === 'document') {
      return `both sides changed the same ${conflict.conflict.reason}`;
    }
    const why = isMerge && conflict.kind === 'refused' ? conflict.reason : ONLY_IN_MERGE;
    return `both sides changed it, and ${why.replace(/\.$/, '')}`;
  });
  return [...new Set(reasons)].join('; ');
}

/**
 * What to say of a file of a page that the driver leaves in conflict: the page by its title, why,
 * which side the file holds, and the git commands for the other side.
 *
 * @param file - The file's path from the top of the repository, as git gives it.
 * @param conflicts - What stays in conflict.
 * @param env - The driver's environment, as git sets it.
 * @returns The words, or none for a file of no page, or outside a repository.
 */
export async function pageConflictWords(
  file: string,
  conflicts: readonly MergeConflict[],
  env: Environment,
): Promise<string | undefined> {
  const item = itemFileAt(file);
  const repository = item && (await openRepository(process.cwd()));
  const named = item && FILES[item.name];
  if (item === undefined || repository === undefined || named === undefined) {
    return undefined;
  }
  const { part, what } = named;
  const isMerge = namedCommits(env).length > 0;
  const side =
    !isMerge && (await isRebasing(repository))
      ? 'the branch that you rebase onto, not of your commit'
      : 'the current branch';
  const title = await titleAt(repository, item.dir, item.id);
  // Git reads these characters in a path as a pattern.
  const page = path.join(path.dirname(file), part).replaceAll(/[*?[\\]/g, (each) => `\\${each}`);
  return [
    `Conflict in the ${what} of "${title}": ${reasonsOf(conflicts, isMerge)}.`,
    `The file has no marks. There it holds the side of ${side}, and git add keeps that side alone.`,
    `To see the other side: git show --textconv ${quoted(`:3:${file}`)}`,
    // Unlike git checkout, git restore takes out a file that the other side does not have.
    `To take the other side in each file of the ${part === 'notes' ? 'notes' : 'text'} in conflict: git restore --theirs -- ${quoted(`:/${page}.*`)}`,
    '',
  ].join('\n');
}
