/** The images outside a project's folder that its compile reads, taken into its files in memory. */
import { foundAt } from '../document/compiled-images.ts';
import { isIncludable } from '../document/included-files.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { ReadProject } from '../project/open-project.ts';
import { imagesRead } from './compile.ts';
import type { CompileOptions } from './compile.ts';
import { ANSWER_LIMIT, asksThrough, NoAnswerError } from './disk-answers.ts';
import type { AsksDisks } from './disk-answers.ts';

/**
 * Takes each image file into a project's files in memory, from the file system that the project
 * came from. It takes in no folder, and nothing where no file is, so the compile finds no image
 * there. It asks the disk of each file for an answer before it reads any.
 *
 * @param project - The project.
 * @param images - The path of each image, as `imagesRead` gives it.
 * @param asksDisks - Asks the disks. By default, the project's file system looks at each file.
 * @throws {@link NoAnswerError} When the disk of a file gives no answer in time.
 * @throws Error What stopped a look or a read, as the file system gave it.
 */
export async function takeInImageFiles(
  { files, fileSystem }: Pick<ReadProject, 'files' | 'fileSystem'>,
  images: readonly string[],
  asksDisks: AsksDisks = asksThrough(fileSystem),
): Promise<void> {
  const silent = await asksDisks(images, ANSWER_LIMIT);
  if (silent !== undefined) {
    throw new NoAnswerError(silent);
  }
  for (const image of images) {
    const found = await foundAt(fileSystem, image);
    if (found && !found.isDirectory()) {
      files.takeIn(image, await fileSystem.readFile(image));
    }
  }
}

/**
 * Takes in each file that `named` gives, and asks it again after each included text file, since that
 * file can name another one.
 *
 * @param project - The project.
 * @param named - Gives the path of each file that a compile reads now, as `imagesRead` does.
 * @param asksDisks - Asks the disks, as `takeInImageFiles` takes it.
 * @throws {@link NoAnswerError} When the disk of a file gives no answer in time.
 * @throws Error What stopped a look or a read, as the file system gave it, and as `named` throws.
 */
export async function takeInNamed(
  project: Pick<ReadProject, 'files' | 'fileSystem'>,
  named: () => Promise<string[]>,
  asksDisks?: AsksDisks,
): Promise<void> {
  const taken = new Set<string>();
  let added: string[];
  do {
    added = (await named()).filter((file) => !taken.has(file));
    if (added.length > 0) {
      await takeInImageFiles(project, added, asksDisks);
    }
    for (const file of added) {
      taken.add(file);
    }
  } while (added.some(isIncludable));
}

/**
 * Takes in each file outside the project's folder that a compile of `model` with `options` reads, as
 * `imagesRead` lists them. An included text file can include another, so it looks again until no new
 * one comes. Call it before the compile, so the compile finds each one.
 *
 * @param project - The project, as `openProject` gives it.
 * @param model - The model, read from `project`.
 * @param options - The compile's options, which choose what it compiles and how it asks the disks.
 * @throws {@link NoAnswerError} When the disk of a file gives no answer in time.
 * @throws Error What stopped a look or a read, as the file system gave it, and as `imagesRead`
 *   throws.
 */
export async function takeInImages(
  project: Pick<ReadProject, 'files' | 'fileSystem'>,
  model: ScrivenerModel,
  options: CompileOptions = {},
): Promise<void> {
  await takeInNamed(project, () => imagesRead(model, options), options.asksDisks);
}
