/** The paths of a compile to many files: the file each value names, and the folders they are in. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentReads } from '../document/document.ts';
import { isMarkdownFile, MARKDOWN } from '../markdown/markdown-files.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { adaptiveTitleAsync } from '../project/project.ts';
import { compiledTitle } from './compiled-synopsis.ts';

/** Whether a value names a file, by its Markdown or MDX extension, rather than a folder. */
export const namesFile: (value: string) => boolean = isMarkdownFile;

/** What a title's name for a file drops: all but the letters and digits of any script, `_` and `-`. */
const DROPPED = /[^\p{L}\p{M}\p{N}_-]+/gu;

/**
 * A title as a file's name: lowercase, each run of spaces a `-`, without what `DROPPED` names. A letter
 * and its accent are one character where Unicode has one, so a title gives one name however it is typed.
 */
const kebabCase = (title: string) =>
  title
    .normalize()
    .toLowerCase()
    .trim()
    .replace(/\s+/g, '-')
    .replace(DROPPED, '')
    .replace(/--+/g, '-')
    .replace(/^-+|-+$/g, '');

/**
 * The file an item goes in, by its value. A value that ends in `.md` or `.mdx` is the file, as the
 * project writes it. Any other value is a folder, and the item's file in it takes the item's title in
 * kebab case, so that the items of one folder each have a file of their own. It reads a document only
 * for an item in a folder that has no binder title.
 *
 * @param value - The item's value: a file, or a folder.
 * @param item - The item.
 * @param documents - The project's documents, as promises.
 * @returns The file's path.
 */
export async function fileOfValueAsync(
  value: string,
  item: BinderItem,
  documents: DocumentReads,
): Promise<string> {
  return namesFile(value) ? value : titledFile(value, await adaptiveTitleAsync(item, documents));
}

/**
 * The file that a compile writes an item to, by its value, as {@link fileOfValueAsync} gives it.
 *
 * @param value - The item's value: a file, or a folder.
 * @param item - The item.
 * @param model - The project that the compile reads.
 * @returns The file's path.
 * @throws UnsupportedError When the title that names the file comes from a synopsis whose file
 *   holds bytes that are not UTF-8.
 */
const compiledFile = async (
  value: string,
  item: BinderItem,
  model: Pick<ScrivenerModel, 'project' | 'documents'>,
): Promise<string> =>
  namesFile(value) ? value : titledFile(value, await compiledTitle(model, item));

/** The file of an item that a compile to many files writes nowhere. */
export const NO_FILE = '';

/**
 * The file that a compile writes an item to, by the value that a custom field gives it. `NO_FILE`
 * where it gives none.
 */
export async function fileByField(
  item: BinderItem,
  field: string,
  model: Pick<ScrivenerModel, 'project' | 'documents'>,
): Promise<string> {
  const value = item.metadata?.custom[field] ?? '';
  return value === '' ? NO_FILE : await compiledFile(value, item, model);
}

/**
 * The file that a title names in a folder, `untitled.md` where the title has no letter or digit.
 *
 * @param folder - The folder's path from the output's top folder, empty for the top folder.
 * @param title - The title.
 */
export const titledFile = (folder: string, title: string): string =>
  `${folder && `${folder}/`}${kebabCase(title) || 'untitled'}${MARKDOWN}`;

/** The folder a file is in, from the output's top folder: empty at the top. */
export const folderOf = (name: string) => name.split('/').slice(0, -1).join('/');

/** Whether a file is in a folder, or below it. Every file is below the top folder. */
export const within = (name: string, folder: string) =>
  folder === '' || name.startsWith(`${folder}/`);
