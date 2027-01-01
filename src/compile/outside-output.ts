/** The files of a compile that would go outside its output folder. */
import * as path from 'pathe';
import type { DocumentReads } from '../document/document.ts';
import { isOutside } from '../project/files.ts';
import { titlesOf } from './case-clashes.ts';
import type { CompiledFile } from './compile-files.ts';
import type { CompiledWithImages } from './compile.ts';

/** A folder to try a file's path in. Which folder it is makes no difference. */
const ANY_FOLDER = '/output';

/**
 * Whether a file's path from the output folder leads out of the folder, such as `../notes.md`. It
 * reads `\\` as `/`, since Windows does.
 */
const leavesOutput = (file: string): boolean => isOutside(ANY_FOLDER, path.join(ANY_FOLDER, file));

/**
 * Stops on an image that would go outside the output folder. An image of the binder has its title as
 * its name, which can hold a path.
 *
 * @param file - The path of the text that the image goes beside, from the output folder.
 * @param compiled - The text's images.
 * @throws Error Which images.
 */
export function refuseOutsideImages(
  file: string,
  { images }: Pick<CompiledWithImages, 'images'>,
): void {
  const outside = images.filter((image) => leavesOutput(path.join(path.dirname(file), image.file)));
  if (outside.length > 0) {
    const named = outside.map((image) => `"${image.file}"`).join(', ');
    throw new Error(
      `scriv-tools writes nothing while an image is outside the output folder: ${named}. Give each image a name with no path.`,
    );
  }
}

/**
 * Stops on a compile to many files where one of them would go outside the output folder.
 *
 * @throws Error Which files, and the items that each holds.
 */
export async function refuseOutsideFiles(
  files: readonly CompiledFile[],
  documents: DocumentReads,
): Promise<void> {
  const named: string[] = [];
  for (const { name, items } of files.filter((file) => leavesOutput(file.name))) {
    named.push(`"${name}" (${(await titlesOf(items, documents)).join(', ')})`);
  }
  if (named.length > 0) {
    throw new Error(
      `scriv-tools writes nothing while a file is outside the output folder: ${named.join(', ')}. Give each item a path in the folder.`,
    );
  }
}
