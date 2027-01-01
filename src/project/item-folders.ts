/**
 * Where a project keeps each item's files: the one place that builds a path from an item's ID, or
 * a file's name from its extension.
 */
import * as path from 'pathe';
import { isFileExtension, isItemId } from '../binder/binder-item.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { DOCUMENT_PARTS } from '../document/document.ts';
import type { DocumentPart } from '../document/document.ts';

/** What ends the name of an item's snapshots folder. */
const SNAPSHOTS_FOLDER = '.snapshots';

/** An item's ID as a path may hold it. One of another shape than a binder item's names no file. */
function named(id: string): string {
  if (!isItemId(id)) {
    throw new EditError(`"${id}" is not a binder item's ID.`);
  }
  return id;
}

/**
 * An item's folder, `Files/Data/<ID>`, which holds its text, notes, synopsis and media.
 *
 * @param dir - The project's `.scriv` folder.
 * @param id - The item's ID.
 * @returns The folder's path.
 * @throws {@link EditError} When the ID is not a binder item's: letters, digits and hyphens.
 */
export const itemFolder = (dir: string, id: string): string =>
  path.join(dir, 'Files', 'Data', named(id));

/**
 * The file in a media item's folder that holds its media, `content.<extension>`.
 *
 * @param extension - The item's file extension, as its metadata gives it.
 * @returns The file's name.
 * @throws {@link EditError} When the extension holds a slash, and so names no file in the folder.
 */
export function mediaFile(extension: string): string {
  if (!isFileExtension(extension)) {
    throw new EditError(`"${extension}" is not a file extension.`);
  }
  return `content.${extension}`;
}

/**
 * An item's snapshots folder, `Snapshots/<ID>.snapshots`.
 *
 * @param dir - The project's `.scriv` folder.
 * @param id - The item's ID.
 * @returns The folder's path.
 * @throws {@link EditError} When the ID is not a binder item's: letters, digits and hyphens.
 */
export const snapshotsFolder = (dir: string, id: string): string =>
  path.join(dir, 'Snapshots', `${named(id)}${SNAPSHOTS_FOLDER}`);

/**
 * Whether a file is in an item's snapshots folder.
 *
 * @param file - The file's path.
 * @returns Whether the folder that holds it is one for snapshots.
 */
export const isSnapshotFile = (file: string): boolean =>
  path.extname(path.dirname(file)) === SNAPSHOTS_FOLDER;

/**
 * The name of one of the files a document of an item is kept in, `<part>.<extension>`, such as
 * `content.rtf` or `notes.styles`.
 *
 * @param part - Which of the item's documents.
 * @param extension - The file's extension, with no dot.
 * @returns The file's name.
 */
export const documentFile = (part: DocumentPart, extension: string): string =>
  `${part}.${extension}`;

/** A file in an item's folder, as its path names it. */
export interface ItemFile {
  /** The project's `.scriv` folder. */
  dir: string;
  /** The item's ID. */
  id: string;
  /** The file's name in the item's folder. */
  name: string;
}

/**
 * The project, item and name of a file in an item's folder, `<project>.scriv/Files/Data/<ID>/<name>`.
 *
 * @param file - The file's path.
 * @returns Where the file is, or nothing for a path that is in no item's folder.
 */
export function itemFileAt(file: string): ItemFile | undefined {
  const folder = path.dirname(file);
  const id = path.basename(folder);
  const data = path.dirname(folder);
  const dir = path.dirname(path.dirname(data));
  const inItem =
    path.extname(dir) === '.scriv' && path.join(dir, 'Files', 'Data') === data && isItemId(id);
  return inItem ? { dir, id, name: path.basename(file) } : undefined;
}

/**
 * The document and extension of a file in an item's folder, from its name, `<part>.<extension>`.
 *
 * @param name - The file's name.
 * @returns Which document the file holds part of, and its extension with no dot, or nothing for a
 *   file that holds no document, such as `synopsis.txt`.
 */
export function documentFileOf(
  name: string,
): { part: DocumentPart; extension: string } | undefined {
  const { name: start, ext } = path.parse(name);
  const part = DOCUMENT_PARTS.find((each) => each === start);
  return part === undefined || ext === '' ? undefined : { part, extension: ext.slice(1) };
}
