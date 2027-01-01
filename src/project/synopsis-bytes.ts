/** The synopses whose files hold bytes that are not UTF-8, which the library reads with marks for them. */
import * as path from 'pathe';
import type { ProjectVersion } from '../binder/binder-compare.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { synopsisFile } from '../document/document.ts';
import { bytesIfThere } from './file-reads.ts';
import { latin1Text, utf8Text } from './files.ts';
import type { Project } from './project.ts';
import { NOT_UTF8 } from '../xml/xml.ts';
import { UnsupportedError } from './unsupported.ts';

/** The character that a read gives in place of bytes that are not UTF-8. */
export const UNREAD_BYTES = '\uFFFD';

/**
 * The file of an item's synopsis, where it holds bytes that are not UTF-8. The library reads such a
 * synopsis with a mark in place of each of those bytes, and a save does not write over the file.
 *
 * @param project - The project, or its folder and files.
 * @param id - The item's ID.
 * @returns The file's path inside the project. None when the synopsis reads whole, or is not there.
 * @throws Error What stopped the read of the file.
 */
export async function synopsisNotUtf8(
  { dir, files }: Pick<Project, 'dir' | 'files'>,
  id: BinderItem['id'],
): Promise<string | undefined> {
  const file = synopsisFile(dir, id);
  const bytes = await bytesIfThere(files.promises, file);
  return bytes === undefined || utf8Text(bytes).utf8 ? undefined : path.relative(dir, file);
}

/** An item's synopsis in one version of a project, to compare with the one in another. */
export interface HeldSynopsis {
  /** The synopsis as it reads. */
  text: string;
  /** Its file, where that holds bytes that are not UTF-8, by its path inside the project. */
  notUtf8?: {
    file: string;
    /** The file's bytes, each as one character. Two synopses can read the same and differ here. */
    bytes: string;
  };
}

/**
 * An item's synopsis in one version of a project.
 *
 * @param version - The version.
 * @param id - The item's ID.
 * @returns The synopsis. Empty text when the item has none.
 * @throws Error What stopped the read of its file.
 */
export async function heldSynopsis(
  { project, documents }: ProjectVersion,
  id: BinderItem['id'],
): Promise<HeldSynopsis> {
  const text = await documents.promises.synopsis(id);
  const file = text.includes(UNREAD_BYTES) ? await synopsisNotUtf8(project, id) : undefined;
  if (file === undefined) {
    return { text };
  }
  const bytes = await project.files.promises.readFile(path.join(project.dir, file));
  return { text, notUtf8: { file, bytes: latin1Text(bytes) } };
}

/**
 * The stop at a synopsis whose file holds bytes that are not UTF-8.
 *
 * @param file - The file, by its path inside the project.
 * @returns The error, which names the file.
 */
export const synopsisStop = (file: string): UnsupportedError =>
  new UnsupportedError(`the synopsis file ${file} with ${NOT_UTF8}`, 'Save the file in UTF-8');
