/**
 * The TargetFile custom field, whose values name the files that a compile to many files writes.
 * The project keeps no other choice of the field that names its files.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentReads } from '../document/document.ts';
import type { Project } from '../project/project.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { fileOfValueAsync, folderOf, namesFile } from './file-paths.ts';

/** The ID Scrivener gives a custom field titled TargetFile, which it keeps when the title changes. */
export const TARGET_FILE_FIELD = 'targetfile';

/** The title of the custom field that Scrivener gives that ID. */
export const TARGET_FILE_TITLE = 'TargetFile';

/**
 * The custom field that names the files of a compile to many files: the project's TargetFile
 * field, or none when it has none and compiles to one file. It stops on a TargetFile field that
 * is not a Text field, whose values name no path.
 */
export function targetFileField(project: Project): string | undefined {
  const found = project.customFields.find(({ id }) => id === TARGET_FILE_FIELD);
  if (!found || found.type === 'Text') {
    return found?.id;
  }
  throw new UnsupportedError(
    `a TargetFile custom field, "${found.title}", that is a ${found.type} field, not a Text field`,
    'Delete it, and add a Text field titled TargetFile in the Custom Metadata of Project Settings',
  );
}

/**
 * The value of an item's TargetFile that gives it the file `file`, a path from the output's top
 * folder, in the form of its value now, `value`. A file's value is the file. A folder's value
 * stays a folder, where the item's title in kebab case gives the file's name in it. None where a
 * folder cannot give the file.
 */
export async function valueFor(
  value: string | undefined,
  file: string,
  item: BinderItem,
  documents: DocumentReads,
): Promise<string | undefined> {
  if (value === undefined || namesFile(value)) {
    return file;
  }
  const folder = folderOf(file);
  return folder !== '' && (await fileOfValueAsync(folder, item, documents)) === file
    ? folder
    : undefined;
}

/**
 * The TargetFile of a new item in the file `file`, a path from the output's top folder: in the form
 * of `value`, the TargetFile of the item beside it or in its place, where that can give the file,
 * as `valueFor` gives it, and else the file itself.
 */
export const newItemTargetFile = async (
  value: string | undefined,
  file: string,
  item: BinderItem,
  documents: DocumentReads,
): Promise<string> => (await valueFor(value, file, item, documents)) ?? file;
