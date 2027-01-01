/**
 * A three-way merge of one page: an item's text or notes. A page is kept in three files: its RTF,
 * its `.styles`, which lists the style IDs that the RTF's style markers number, and its `.comments`.
 * It merges on the model, as `version merge` merges an item's text: different paragraphs both
 * apply, and different words of one paragraph. The same words conflict. Git merges each of the
 * three files on its own, so the merge works out the whole page, and gives each file as git is to
 * write it.
 */
import * as path from 'pathe';
import { readsSame } from './document-compare.ts';
import { mergeDocument } from './document-merge.ts';
import { sidesInOneFont } from './one-font.ts';
import {
  DOCUMENT_FILES,
  projectDocuments,
  documentRtf,
  readDocumentText,
  withFont,
} from '../document/document.ts';
import type { DocumentPart, DocumentText } from '../document/document.ts';
import type { Styles } from '../edit/edit-pieces.ts';
import { withStyleList } from '../edit/used-styles.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { documentFile, itemFolder } from '../project/item-folders.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { readStyles } from '../project/project-styles.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { bytesIfThere } from '../project/file-reads.ts';
import { projectFont } from '../project/project-fonts.ts';
import { preferencesPath } from '../rtf/plain-look.ts';
import type { FontOf } from '../rtf/text-font.ts';
import { bytesOf, onDiskAsync } from '../project/save-content.ts';
import type { FileContent } from '../project/save-content.ts';
import { documentContents } from '../project/saved-documents.ts';
import type { MergeConflict } from './project-merge.ts';

/** A page: the project it is in, its item, and which of the item's documents it is. */
export interface Page {
  /** The project's `.scriv` folder. */
  dir: string;
  /** The item's ID. */
  id: string;
  /** Which of the item's documents: its text or its notes. */
  part: DocumentPart;
}

/** One thing in each of the three versions of a merge. */
export interface Sides<T> {
  /** In the version both sides came from. */
  base: T;
  /** In our version. */
  ours: T;
  /** In their version. */
  theirs: T;
}

/** The sides of a merge. */
export const SIDES = ['base', 'ours', 'theirs'] as const;

/** Each of a page's files, by its path, as one side holds it: `undefined` where it has none. */
type Contents = Map<string, FileContent>;

/**
 * The files that a page is kept in, by path: its RTF, its style IDs and its comments, in that
 * order.
 *
 * @param page - The page.
 * @returns The files' paths.
 */
export const pageFiles = ({ dir, id, part }: Page): string[] =>
  DOCUMENT_FILES.map((extension) => path.join(itemFolder(dir, id), documentFile(part, extension)));

/** What one side holds of each of `paths`. */
async function contents(files: MemoryFiles, paths: readonly string[]): Promise<Contents> {
  const held: Contents = new Map();
  for (const file of paths) {
    held.set(file, await onDiskAsync(files.promises, file));
  }
  return held;
}

/** Whether two sides hold the same page. */
const samePage = (one: Contents, other: Contents) =>
  [...one].every(([file, content]) => other.get(file) === content);

/**
 * The side whose file git keeps as it is, without a merge driver: the side that changed it, or
 * ours when neither did or both made the same change. None when both changed it, each its own way.
 */
function keptSide(base: FileContent, ours: FileContent, theirs: FileContent) {
  if (theirs === base || theirs === ours) {
    return 'ours';
  }
  return ours === base ? 'theirs' : undefined;
}

/** The styles of the project on every side, so that a style one side added has its name. */
async function everyStyle(dir: string, sides: Sides<MemoryFiles>): Promise<ProjectStyle[]> {
  const byId = new Map<string, ProjectStyle>();
  for (const side of ['ours', 'theirs', 'base'] as const) {
    for (const style of await readStyles(dir, sides[side].promises)) {
      if (!byId.has(style.id)) {
        byId.set(style.id, style);
      }
    }
  }
  return [...byId.values()];
}

/** A document merged, what both sides changed in the same place, and why theirs would not go in. */
interface DocumentMerged {
  document: DocumentText;
  conflicts: MergeConflict[];
  refused?: string;
}

/** Merges three versions of one document, and names the conflicts by `item` and `part`. */
async function mergeVersions(
  project: Styles,
  [was, mine, other]: readonly [DocumentText, DocumentText, DocumentText],
  item: string,
  part: DocumentPart,
): Promise<DocumentMerged> {
  if (readsSame(project, was, other)) {
    return { document: mine, conflicts: [] };
  }
  const merged = await mergeDocument(project, was, mine, other);
  const conflicts: MergeConflict[] = merged.conflicts.map((conflict) => ({
    kind: 'document',
    item,
    part,
    conflict,
  }));
  return { document: merged.document, conflicts, refused: merged.refused };
}

/** A page merged: each of its files as the merge writes it, and what stays in conflict. */
export interface MergedPage {
  /**
   * Each file's content, by its path, `undefined` where the page has no such file: as the merge
   * driver writes it where both sides changed it, and as git keeps it otherwise. What both sides
   * changed in the same place (a `document` conflict) stays as ours has it within the merged page.
   * Where the page could not merge (a `refused` conflict), each file is as ours has it.
   */
  files: Map<string, string | undefined>;
  /** What both sides changed in the same place, and why the page could not merge, if it could not. */
  conflicts: MergeConflict[];
}

/**
 * Page `page` as `files` hold it, each by its path.
 */
export async function readPage(page: Page, files: Contents): Promise<DocumentText> {
  const held = [...files].flatMap(([file, content]): [string, Uint8Array][] =>
    content === undefined ? [] : [[file, bytesOf(file, content)]],
  );
  return await projectDocuments(page.dir, memoryFiles(held)).promises.text(page.id, page.part);
}

/**
 * The merged page's files, fitted to what git does with each by itself. Git keeps a file that only
 * one side changed as that side has it, and runs the merge driver only for a file both sides
 * changed. A merged page whose style IDs git keeps from one side numbers its markers by that list.
 * The page that git's files and the driver's together hold must read as the merged page. A merged text
 * with no font takes the one that `fontOf` gives.
 *
 * @returns Each file as the merge leaves it, or why the merged page does not fit what git keeps.
 */
async function fitted(
  page: Page,
  project: Styles,
  held: Sides<Contents>,
  documents: Sides<DocumentText>,
  merged: DocumentText,
  fontOf: FontOf,
): Promise<Contents | string> {
  const paths = pageFiles(page);
  const kept = (file: string) =>
    keptSide(held.base.get(file), held.ours.get(file), held.theirs.get(file));
  const styles = paths[1]!;
  const listSide = kept(styles);
  const listed =
    listSide === undefined ? merged : withStyleList(merged, documents[listSide].styleIds);
  if (listed === undefined) {
    return `git keeps ${path.basename(styles)} as ${listSide} has it, and it does not list every style that the merged page uses.`;
  }
  const document = documentRtf(listed) === '' ? listed : withFont(listed, fontOf);
  const written = documentContents(itemFolder(page.dir, page.id), page.part, document);
  const files: Contents = new Map();
  for (const file of paths) {
    const side = kept(file);
    const content = side === undefined ? written.get(file) : held[side].get(file);
    if (content === undefined && side === undefined) {
      return `both sides changed ${path.basename(file)}, and the merged page keeps nothing in it, so the file goes. Git cannot take a file out in a merge driver.`;
    }
    files.set(file, content);
  }
  // A file that git keeps can have no font, where the merged page has one.
  const read = await readPage(page, files);
  const inFont = sidesInOneFont({ base: document, ours: document, theirs: read });
  if (!readsSame(project, inFont.ours, inFont.theirs)) {
    const unfit = paths.filter((file) => files.get(file) !== written.get(file));
    const named = unfit.map((file) => `${path.basename(file)} as ${kept(file)} has it`);
    return `git keeps ${named.join(', and ')}, and it does not fit the merged page.`;
  }
  return files;
}

/**
 * Merges three versions of one page into each of the files that keep it. Where theirs is the base
 * or ours, or ours is the base, the page comes out as the other side has it, from its files' bytes
 * alone. It waits for each file as it comes to it, and reads the styles only for a merge.
 *
 * @param page - The page.
 * @param sides - Each version's files, which hold at least the page's files, and the project's
 *   `Files/styles.xml` and `Settings/projectpreferences.xml`. Ours gives the font of a merged text
 *   that has none.
 * @returns The merged page's files, and what could not merge. Where the merge refused, or could not
 *   fit what git keeps by itself, the files are ours, and a `refused` conflict says why.
 */
export async function mergePage(page: Page, sides: Sides<MemoryFiles>): Promise<MergedPage> {
  const paths = pageFiles(page);
  const held: Sides<Contents> = {
    base: await contents(sides.base, paths),
    ours: await contents(sides.ours, paths),
    theirs: await contents(sides.theirs, paths),
  };
  if (samePage(held.theirs, held.base) || samePage(held.theirs, held.ours)) {
    return { files: held.ours, conflicts: [] };
  }
  if (samePage(held.ours, held.base)) {
    return { files: held.theirs, conflicts: [] };
  }
  const { dir, id, part } = page;
  const project: Styles = { styles: await everyStyle(dir, sides), files: sides.ours };
  const read = (files: MemoryFiles) => projectDocuments(dir, files).promises.text(id, part);
  const documents: Sides<DocumentText> = {
    base: await read(sides.base),
    ours: await read(sides.ours),
    theirs: await read(sides.theirs),
  };
  const versions = [documents.base, documents.ours, documents.theirs] as const;
  const merged = await mergeVersions(project, versions, id, part);
  const settings = await bytesIfThere(sides.ours.promises, preferencesPath(dir));
  const files =
    merged.refused ??
    (await fitted(page, project, held, documents, merged.document, projectFont(dir, settings)));
  if (typeof files === 'string') {
    const refused: MergeConflict = { kind: 'refused', item: id, part, reason: files };
    return { files: held.ours, conflicts: [...merged.conflicts, refused] };
  }
  return { files, conflicts: merged.conflicts };
}

/** The merge of three versions of RTF in no item's folder. */
export interface MergedRtf {
  /** The merged RTF, or ours where theirs could not go in on it. */
  text: string;
  /** What both sides changed in the same place, and why the RTF could not merge, if it could not. */
  conflicts: MergeConflict[];
}

/**
 * Merges three versions of RTF that is no item's page, such as a snapshot's, which no `.styles` or
 * `.comments` file goes with. It merges as {@link mergePage} merges a page. RTF alone does not say what
 * font its project gives, so text with no font takes the one that another version has, or none.
 *
 * @param base - The RTF of the version both sides came from.
 * @param ours - The RTF of our version.
 * @param theirs - The RTF of their version.
 * @param name - What names the RTF in a conflict, such as its path.
 * @returns The merged RTF, and what both sides changed in the same place, which stays as ours has
 *   it. When theirs could not go in on ours, the RTF is ours, and a `refused` conflict says why.
 */
export async function mergeRtf(
  base: string,
  ours: string,
  theirs: string,
  name: string,
): Promise<MergedRtf> {
  if (theirs === base || theirs === ours) {
    return { text: ours, conflicts: [] };
  }
  if (ours === base) {
    return { text: theirs, conflicts: [] };
  }
  const project: Styles = { styles: [], files: memoryFiles() };
  const versions = [
    readDocumentText(base),
    readDocumentText(ours),
    readDocumentText(theirs),
  ] as const;
  const merged = await mergeVersions(project, versions, name, 'content');
  if (merged.refused !== undefined) {
    const refused: MergeConflict = {
      kind: 'refused',
      item: name,
      part: 'content',
      reason: merged.refused,
    };
    return { text: ours, conflicts: [...merged.conflicts, refused] };
  }
  return { text: documentRtf(merged.document), conflicts: merged.conflicts };
}
