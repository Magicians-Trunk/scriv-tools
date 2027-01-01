/**
 * The merge of a project's `Files/styles.xml` in git. The list merges style by style. Where a side
 * removed a style, the merge reads the pages of both sides that name it, and keeps the style if a
 * merged page uses it.
 */
import * as path from 'pathe';
import { readTree } from 'isomorphic-git';
import { at } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import { isItemId } from '../binder/binder-item.ts';
import { mergePage, pageFiles, readPage, SIDES } from '../compare/page-merge.ts';
import type { Page, Sides } from '../compare/page-merge.ts';
import { mergeStyles, sharedNames, withStylesUsed } from '../compare/styles-merge.ts';
import type { MergedStyles } from '../compare/styles-merge.ts';
import { DOCUMENT_PARTS, documentRichText, projectDocuments } from '../document/document.ts';
import { usedStyleIds } from '../edit/used-styles.ts';
import { latin1Text, textBytes } from '../project/files.ts';
import { memoryFiles } from '../project/memory-files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { projectFont } from '../project/project-fonts.ts';
import { readStyles, stylesFilePath, stylesText } from '../project/project-styles.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { preferencesPath } from '../rtf/plain-look.ts';
import { hasFont } from '../rtf/text-font.ts';
import { newUnread } from '../xml/xml-codec.ts';
import type { FontOf } from '../rtf/text-font.ts';
import type { Unread } from '../xml/xml-codec.ts';
import {
  checkedCommits,
  fileAt,
  keptBytes,
  notInCommit,
  pageSides,
  refused,
} from './page-driver.ts';
import type { Environment, FileMerged } from './page-driver.ts';

/** The items that a commit keeps a folder for, in the project `dir`. */
export async function itemsAt(
  repository: Repository,
  commit: string,
  dir: string,
): Promise<string[]> {
  const data = path.join(dir, 'Files', 'Data');
  const read = await readTree({ ...at(repository), oid: commit, filepath: data }).catch(
    notInCommit,
  );
  return (read?.tree ?? []).flatMap(({ path: id, type }) =>
    type === 'tree' && isItemId(id) ? [id] : [],
  );
}

/** The pages whose list of style IDs, on any side, names one of `styles`. */
async function pagesNaming(
  repository: Repository,
  commits: Sides<string>,
  dir: string,
  styles: readonly string[],
): Promise<Page[]> {
  const pages = new Map<string, Page>();
  for (const side of SIDES) {
    for (const id of await itemsAt(repository, commits[side], dir)) {
      for (const part of DOCUMENT_PARTS) {
        const page: Page = { dir, id, part };
        const [, list = ''] = pageFiles(page);
        const bytes = pages.has(list) ? undefined : await fileAt(repository, commits[side], list);
        const ids = bytes && latin1Text(bytes).split(',');
        if (styles.some((style) => ids?.includes(style))) {
          pages.set(list, page);
        }
      }
    }
  }
  return [...pages.values()];
}

/**
 * The IDs of `removed` styles that the merged pages use. A page in conflict can end as any side has it,
 * so it uses the styles of each.
 */
async function stylesUsed(
  repository: Repository,
  commits: Sides<string>,
  dir: string,
  removed: MergedStyles['removed'],
): Promise<Set<string>> {
  const used = new Set<string>();
  for (const page of await pagesNaming(repository, commits, dir, [...removed.keys()])) {
    const sides = await pageSides(repository, commits, page);
    const { files, conflicts } = await mergePage(page, sides);
    const textOf = (side: MemoryFiles) =>
      projectDocuments(dir, side).promises.text(page.id, page.part);
    const documents =
      conflicts.length > 0
        ? [await textOf(sides.ours), await textOf(sides.theirs)]
        : [await readPage(page, files)];
    documents.flatMap(usedStyleIds).forEach((id) => used.add(id));
  }
  return used;
}

/** The styles that the bytes of a list hold, and in `unread` what the library does not know of them. */
export const readList = (dir: string, bytes: Uint8Array, unread: Unread): Promise<ProjectStyle[]> =>
  readStyles(
    dir,
    memoryFiles(bytes.length > 0 ? [[stylesFilePath(dir), bytes]] : []).promises,
    unread,
  );

/** The project that holds a `Files/styles.xml`. */
const projectOf = (file: string) => path.dirname(path.dirname(file));

/**
 * Merges the `Files/styles.xml` of a project, as git hands a merge driver its three versions. Each
 * style merges alone. One that both sides changed, each its own way, stays as ours has it, in conflict.
 * One that a side removed stays in the list where a merged page uses it. One with no font takes the
 * font of our project's settings, and stays as it was where the driver cannot tell the merge's commits.
 *
 * @param file - The file's path from the top of the repository, as git gives it, from where git
 *   runs the driver.
 * @param handed - The three versions of the file that git handed the driver.
 * @param env - The driver's environment, as git sets it.
 * @returns The file to write over ours, and what stays in conflict. Where a side removed a style and
 *   the driver cannot tell the merge's commits, the file is ours, and a `refused` conflict says why.
 */
export async function mergeStylesFile(
  file: string,
  handed: Sides<Uint8Array>,
  env: Environment,
): Promise<FileMerged> {
  const kept = keptBytes(handed);
  if (kept !== undefined) {
    return { bytes: kept, conflicts: [] };
  }
  const dir = projectOf(file);
  const unread = newUnread();
  const lists: Sides<ProjectStyle[]> = {
    base: await readList(dir, handed.base, unread),
    ours: await readList(dir, handed.ours, unread),
    theirs: await readList(dir, handed.theirs, unread),
  };
  const merged = mergeStyles(lists, memoryFiles());
  const lacksFont = [...merged.styles, ...merged.removed.values()].some(
    ({ format }) => !hasFont(documentRichText(format)),
  );
  let used = new Set<string>();
  let fontOf: FontOf | undefined;
  if (merged.removed.size > 0 || lacksFont) {
    const found = await checkedCommits(file, handed, env);
    if (typeof found !== 'string') {
      const { repository, commits } = found;
      if (merged.removed.size > 0) {
        used = await stylesUsed(repository, commits, dir, merged.removed);
      }
      fontOf = projectFont(dir, await fileAt(repository, commits.ours, preferencesPath(dir)));
    } else if (merged.removed.size > 0) {
      return { bytes: handed.ours, conflicts: [refused(file, 'content', found)] };
    }
  }
  const sides = [lists.ours, lists.theirs, lists.base];
  const styles = withStylesUsed(merged, sides, used);
  const conflicts = [...merged.conflicts, ...sharedNames(styles, sides)];
  return { bytes: textBytes(stylesText(styles, unread, fontOf)), conflicts };
}
