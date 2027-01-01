/** The images that a compile comes to: each kept by its name, and the look for the file of one. */
import * as path from 'pathe';
import type { CompileFormat } from '../compile/compile-format.ts';
import { encodedPart } from '../compile/file-address.ts';
import type { FileReads } from '../project/file-reads.ts';
import type { Project } from '../project/project.ts';
import type { Picture } from '../rtf/rich-text.ts';
import { pdfPageSize } from './pdf-page-size.ts';
import { pictureBytes, shownSize } from '../rtf/rich-text-pictures.ts';

/** An image a compile refers to: how it names and defines it, and the file that goes beside the text. */
export interface CompiledImage {
  /** What the label of each reference to it starts with. */
  name: string;
  /** The image's file name beside the compiled text. */
  file: string;
  /** The size that its definition gives, in points, where it gives one. */
  size?: {
    /** How wide the image shows. */
    width: number | string;
    /** How high the image shows. */
    height: number | string;
  };
  /** Where an embedded picture's bytes are. */
  picture?: Picture;
  /** Where the file of a linked image, or of one in the binder, is. */
  from?: string;
  /** Whether the project holds that file, as an image in its binder. */
  inBinder?: true;
  /** Whether it has no name of its own, so that the end of the compile puts a number after it. */
  unnamed?: true;
}

/** What a picture with no file name is called, before its number. */
export const UNNAMED_IMAGE = 'Image';

/** The address of an image's file, as the text writes it: Markdown ends one at a space. */
export const imageAddress = ({ file }: Pick<CompiledImage, 'file'>): string => encodedPart(file);

/**
 * What the definition of an image says: the address of its file, and its size when it has one. Pandoc takes the size
 * as attributes in braces, and MultiMarkdown takes it bare.
 */
export function definitionOf(
  image: CompiledImage,
  { usePandocSyntax }: Pick<CompileFormat, 'usePandocSyntax'>,
): string {
  const { size } = image;
  const address = imageAddress(image);
  if (!size) {
    return address;
  }
  const { width, height } = size;
  return usePandocSyntax
    ? `${address} {width=${width} height=${height}}`
    : `${address} width=${width}px height=${height}px`;
}

/** The extension of a PDF's file. */
export const PDF = 'pdf';

/**
 * An embedded picture as an image of this name, in the size that it shows at when not its own. A PDF
 * always has the size of its page.
 */
export function pictureImage(name: string, picture: Picture): CompiledImage {
  const size = picture.extension === PDF ? pdfPageSize(pictureBytes(picture)) : shownSize(picture);
  return { name, file: `${name}.${picture.extension}`, ...(size ? { size } : {}), picture };
}

/** What Scrivener writes for an image linked to a file that is not there. */
export const MISSING_IMAGE = 'MISSING_IMAGE:';

/** The file a linked image's path names: a relative path is from the folder the project is in. */
export const linkedImageFile = ({ dir }: Pick<Project, 'dir'>, linked: string) =>
  path.resolve(path.dirname(dir), linked);

/** An image that a compile did not find. */
export interface ImageNotFound {
  /** The path or the name of the image, as the text gives it. */
  path: string;
  /** The file that the compile looked for, where the text gives the path of one. */
  file?: string | undefined;
}

/** An image that an item's text names, where the compile found none. */
export interface MissingImage extends ImageNotFound {
  /** Whether it is a text file that an include names, in place of an image. */
  text?: true | undefined;
  /** The included document whose text links to it, by binder ID, when one does. */
  included?: string | undefined;
  /** The part of a section layout that names it, such as `the prefix of the section layout "Text"`. */
  layout?: string | undefined;
}

/**
 * How a file system says that no file can be at a path: nothing is there, a file is in the place of
 * a folder, or no path is written that way.
 */
export const NO_FILE: ReadonlySet<unknown> = new Set([
  'ENOENT',
  'ENOTDIR',
  'ERR_INVALID_ARG_VALUE',
]);

/**
 * What is at the path that a compile's text gives an image. It reads no bytes.
 *
 * @param reads - The file system to look at.
 * @param at - The path, resolved.
 * @returns What the files keep of it, or none where no file can be there.
 * @throws Error Any other failure, as the files give it.
 */
export const foundAt = (
  reads: Pick<FileReads, 'stat'>,
  at: string,
): Promise<Awaited<ReturnType<FileReads['stat']>> | undefined> =>
  reads
    .stat(at)
    .catch((failed: unknown) =>
      NO_FILE.has(Reflect.get(Object(failed), 'code')) ? undefined : Promise.reject(failed),
    );
