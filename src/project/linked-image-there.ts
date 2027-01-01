/**
 * Whether the files of linked images are there, for the text that Scrivener's search index holds. A
 * look at a share that stopped answering can last for good, so the looks of one call have a limit.
 */
import * as path from 'pathe';
import { foundAt, linkedImageFile } from '../document/compiled-images.ts';
import type { ImageSource } from '../document/image-source.ts';
import { isOutside } from './files.ts';
import type { FileReads } from './file-reads.ts';
import type { Project } from './project.ts';

/**
 * A look for files outside the project that the save can give up on, such as one in a process of its
 * own. A look in the save's own process that never ends keeps that process alive.
 *
 * The look can hold nothing that keeps the process alive, as a child process with no reference does.
 * So the caller's timer for `stop` must keep the process alive while the caller waits.
 *
 * @param files - The files' paths.
 * @param stop - Aborts as the time of the looks is over. The answers so far then come at once.
 * @returns Whether each file is there, in their order. One with no answer counts as there.
 */
export type LooksOutside = (files: readonly string[], stop: AbortSignal) => Promise<boolean[]>;

/** The project whose text links to images, and where the images outside it are. */
export interface LinkedFrom {
  /** Its folder, its files, and the file system that it came from, if any. */
  project: Pick<Project, 'dir' | 'files' | 'fileSystem'>;
  /** Where its image files are, for a project whose folder is not its real place. */
  imageSource?: ImageSource | undefined;
  /**
   * Looks for the images outside the project's folder, on the disk that the project came from. It gets
   * one call at most from each save or search, and none with an image source. By default,
   * the project's file system looks.
   */
  looksOutside?: LooksOutside | undefined;
}

/**
 * The file that a linked image's path names, by its real place.
 *
 * @param from - The project, and where its images are.
 * @param linked - The path, as the link gives it.
 * @returns The file's path.
 */
export const linkedImageAt = ({ project, imageSource }: LinkedFrom, linked: string): string =>
  imageSource ? path.resolve(imageSource.folder, linked) : linkedImageFile(project, linked);

/** Whether a file is at a path. One that the files cannot look at counts as there. */
const isFound = (reads: Pick<FileReads, 'stat'>, file: string): Promise<boolean> =>
  foundAt(reads, file).then(
    (found) => found !== undefined,
    () => true,
  );

/**
 * Whether the file of a linked image is there. It looks in the project's files, and for an image
 * outside the project's folder also on the file system that the project came from. With an image
 * source, it looks only there. It reads no file.
 *
 * @param from - The project, and where its images are.
 * @param file - The file's path, as {@link linkedImageAt} gives it.
 * @returns Whether it is there.
 */
async function isLinkedImageThere(
  { project, imageSource }: LinkedFrom,
  file: string,
): Promise<boolean> {
  if (imageSource) {
    return await isFound(imageSource.reads, file);
  }
  const { dir, files, fileSystem } = project;
  if (await isFound(files.promises, file)) {
    return true;
  }
  return fileSystem !== undefined && isOutside(dir, file) && (await isFound(fileSystem, file));
}

/** How long the looks of one call wait for their answers, all together, in milliseconds. */
export const LOOKS_LIMIT = 1000;

/**
 * The looks of one call, such as a save or a search. They go out two at once, since each look that
 * never ends holds one of the few threads that Node.js has for files. They wait no longer than
 * {@link LOOKS_LIMIT} together, however many times the call asks. An image with no answer by then
 * counts as there, and no other look starts.
 */
export class LinkedImageLooks {
  readonly #from: LinkedFrom;
  /** How much of the limit is left, in milliseconds. */
  #left = LOOKS_LIMIT;

  /** @param from - The project, and where its images are. */
  constructor(from: LinkedFrom) {
    this.#from = from;
  }

  /**
   * Whether each of some images is there.
   *
   * @param images - Their files, as {@link linkedImageAt} gives them.
   * @returns An answer for each, in their order.
   */
  async areThere(images: readonly string[]): Promise<boolean[]> {
    const found = images.map(() => true);
    if (images.length === 0 || this.#left <= 0) {
      return found;
    }
    const { looksOutside, imageSource } = this.#from;
    if (looksOutside && !imageSource) {
      return await this.#areThereBy(looksOutside, images);
    }
    const started = performance.now();
    const next = images.entries();
    const over = Promise.withResolvers<number>();
    const timer = setTimeout(over.resolve, this.#left, 0);
    const looks = Promise.all([this.#lookAtEach(next, found), this.#lookAtEach(next, found)]);
    const left = looks.then(() => this.#left - (performance.now() - started));
    this.#left = await Promise.race([left, over.promise]);
    clearTimeout(timer);
    // A look that ends late writes in `found`, so the caller gets a copy.
    return [...found];
  }

  /** Whether each image is there, where `looksOutside` looks for those that are not in the project. */
  async #areThereBy(looksOutside: LooksOutside, images: readonly string[]): Promise<boolean[]> {
    const { dir, files, fileSystem } = this.#from.project;
    const found = await Promise.all(images.map((image) => isFound(files.promises, image)));
    const asked = [...images.keys()].filter(
      (at) => !found[at] && fileSystem !== undefined && isOutside(dir, images[at]!),
    );
    if (asked.length === 0) {
      return found;
    }
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), this.#left);
    // The one call takes all of the time, so an image that comes later counts as there.
    this.#left = 0;
    const answers = await looksOutside(
      asked.map((at) => images[at]!),
      stop.signal,
    );
    clearTimeout(timer);
    for (const [index, at] of asked.entries()) {
      found[at] = answers[index]!;
    }
    return found;
  }

  /** Looks at the images one after another, until the time is over. */
  async #lookAtEach(next: Iterable<[number, string]>, found: boolean[]): Promise<void> {
    for (const [at, image] of next) {
      found[at] = await isLinkedImageThere(this.#from, image);
      if (this.#left <= 0) {
        return;
      }
    }
  }
}
