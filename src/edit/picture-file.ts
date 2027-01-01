/** A picture to embed, read from its file, as macOS writes one into RTF. */
import * as path from 'pathe';
import { base64Bytes, hexOf } from '../project/files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import type { OutsideFiles } from '../project/unread-files.ts';
import { isFailedRead } from '../project/held-files.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { fileFrom } from '../document/image-source.ts';
import { ownSize } from '../document/image-own-size.ts';
import { isImageExtension } from '../document/binder-images.ts';
import { pictureNameGroup } from '../rtf/rich-text-pictures.ts';
import type { Picture } from '../rtf/rich-text.ts';
import { EditError } from './edit-pieces.ts';
import type { Size } from './picture-size.ts';

/** Each kind of picture file RTF can hold, by its extension, and how RTF names it. */
const PICTURE_FILES: Record<string, { word: string; extension: string }> = {
  '.jpg': { word: 'jpegblip', extension: 'jpg' },
  '.jpeg': { word: 'jpegblip', extension: 'jpg' },
  '.png': { word: 'pngblip', extension: 'png' },
};

/** Twips to the pixel, as macOS writes a picture's size. */
const TWIPS = 20;

/**
 * What a file system answers where a path holds no file: nothing, a folder, a file as a folder, or a
 * path that no file can have.
 */
const NO_FILE: ReadonlySet<unknown> = new Set([
  'ENOENT',
  'EISDIR',
  'ENOTDIR',
  'ERR_INVALID_ARG_VALUE',
]);

/** Nothing, for a read where no file is. Throws any other failure, as the read gave it. */
function noFile(failed: unknown): undefined {
  if (isFailedRead(failed) || !NO_FILE.has(Reflect.get(Object(failed), 'code'))) {
    throw failed;
  }
  return undefined;
}

/** The bytes in a megabyte, and the most megabytes that a new picture's file can have. */
const MEGABYTE = 1_000_000;
const MOST_MEGABYTES = 100;

/** How a file system answers for links that lead back to each other. */
const LINKS_IN_A_CIRCLE = 'ELOOP';

/**
 * Whether a file is at a path outside the project. It stops on one that is no picture to read: a file
 * with another ending, a device or a pipe, whose read may never end, and a file that is too large.
 *
 * @throws {@link EditError} What is wrong with the file.
 */
async function isPicture(reads: OutsideFiles['reads'], file: string, at: string): Promise<boolean> {
  if (!isImageExtension(path.extname(at).slice(1))) {
    throw new EditError(`${file} does not have the ending of a picture file, such as .png.`);
  }
  let found;
  try {
    found = await reads.stat(at);
  } catch (failed) {
    if (Reflect.get(Object(failed), 'code') === LINKS_IN_A_CIRCLE) {
      throw new EditError(`${file} is a link that leads back to itself, so it leads to no file.`);
    }
    noFile(failed);
    return false;
  }
  if (!found.isFile() && !found.isDirectory()) {
    throw new EditError(`${file} is a device or a pipe, not a picture file.`);
  }
  if (found.size > MOST_MEGABYTES * MEGABYTE) {
    throw new EditError(
      `${file} is larger than ${MOST_MEGABYTES} MB, the most that a new picture can have.`,
    );
  }
  return true;
}

/**
 * The bytes of a picture file outside the project, from the file system that the project came from.
 * None where no file is there, or where the path or the project names no place to look.
 *
 * @throws {@link UnsupportedError} When the project takes no file from outside it.
 */
async function bytesOutside(
  { origin, picturesFrom }: MemoryFiles,
  file: string,
  home: string | undefined,
): Promise<Uint8Array | undefined> {
  const at = fileFrom({ folder: picturesFrom, home }, file);
  const outside = origin?.outside;
  if (at === undefined || outside === undefined) {
    return undefined;
  }
  if (outside.isRefused) {
    throw new UnsupportedError(
      `the file ${file}, from outside the project`,
      'Import the file into the project, or allow the files from outside it',
    );
  }
  if (!(await isPicture(outside.reads, file, at))) {
    return undefined;
  }
  const bytes = await outside.reads.readFile(at).catch(noFile);
  if (bytes !== undefined) {
    outside.taken.add(at);
  }
  return bytes;
}

/** Whether a path starts from a folder that it does not name. */
const isRelative = (file: string) => !path.isAbsolute(file) && !/^~(?:\/|$)/.test(file);

/**
 * The bytes of the picture file at a path: one that the project's files hold, else one outside the
 * project. A read that fails stops with what stopped it, which names the file.
 *
 * @throws {@link EditError} When no file is there. It names the path as written.
 */
async function bytesAt(files: MemoryFiles, file: string, home?: string): Promise<Uint8Array> {
  const bytes =
    (await files.promises.readFile(file).catch(noFile)) ?? (await bytesOutside(files, file, home));
  if (bytes === undefined) {
    const from = isRelative(file) ? files.picturesFrom : undefined;
    throw new EditError(`There is no file at ${file}${from === undefined ? '' : ` in ${from}`}.`);
  }
  return bytes;
}

/**
 * A picture's own size in pixels, as a person sees it. `file` names it where its bytes give none, or
 * where it is no base64.
 */
function sizeOf(picture: Uint8Array | string, file: string): Size {
  let own;
  try {
    own = ownSize(typeof picture === 'string' ? base64Bytes(picture) : picture);
  } catch {
    own = undefined;
  }
  if (own === undefined) {
    throw new EditError(`${file} has no size this can read.`);
  }
  return own;
}

/**
 * The own size in pixels of the picture file that an image links to. The compile takes a `~` in a
 * link as the name of a folder, so this does too.
 */
export const fileSize = async (files: MemoryFiles, file: string): Promise<Size> =>
  sizeOf(await bytesAt(files, file), file);

/**
 * A picture to embed, from its file, as macOS writes one: the file's own size in pixels, and the
 * size it shows at. `data` is the file in base64, where no path holds it.
 */
export async function pictureFrom(
  files: MemoryFiles,
  file: string,
  shown?: Size,
  data?: string,
): Promise<Picture> {
  const kind = PICTURE_FILES[path.extname(file).toLowerCase()];
  if (!kind) {
    throw new EditError(`${file} is not a picture this can embed.`);
  }
  const name = path.basename(file, path.extname(file));
  const picture = data ?? (await bytesAt(files, file, files.home?.()));
  const own = sizeOf(picture, file);
  const { width, height } = shown ?? own;
  const size = `\\picw${own.width}\\pich${own.height}\\picwgoal${width * TWIPS}\\pichgoal${height * TWIPS}`;
  const hex = hexOf(typeof picture === 'string' ? base64Bytes(picture) : picture);
  const rtf = `{\\*\\shppict{\\pict ${pictureNameGroup(name)}${size}\\${kind.word} ${hex}}}`;
  return { rtf, name, extension: kind.extension };
}
