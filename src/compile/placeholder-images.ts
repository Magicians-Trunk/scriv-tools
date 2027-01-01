import * as path from 'pathe';
import { foundAt } from '../document/compiled-images.ts';
import type { CompiledImage } from '../document/compiled-images.ts';
import { binderImageFile, isImage, isImageExtension } from '../document/binder-images.ts';
import { ownSize } from '../document/image-own-size.ts';
import { fileAt, imageSourceOf } from '../document/image-source.ts';
import type { ImageNaming } from '../document/image-source.ts';
import type { Size } from '../edit/picture-size.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { CompileInput } from '../project/model.ts';
import { flatten } from '../project/project.ts';
import { unsupported } from './placeholder-value.ts';
import type { Value } from './placeholder-value.ts';
import { imageBytes } from './image-names.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { imageInPlace, imageReference } from './output.ts';

/** The placeholder of an image, by its title in the binder or by the path of its file. */
export const IMAGE = 'img';

/** What an image placeholder reads: the project, and the source of its images. */
export type ImageInput = Pick<CompileInput, 'project' | 'imageSource'>;

/** What separates an image's name from its width and height in `<$img:…>`. */
const IMAGE_OPTION = ';';

/** The name or the path in an image placeholder's argument, without its width and height. */
export function imageName(argument: string): string {
  const named = argument.indexOf(IMAGE_OPTION);
  return named < 0 ? argument : argument.slice(0, named);
}

/**
 * A width or a height in points above 0, or the width in an ebook, which alone can be a percent, in
 * the options of an image placeholder.
 */
const SIZE_OPTION = /^(?:(w|h)=(0*[1-9]\d*)|ebook=\d+%?)$/;

/** A width, a height or both, in points, as the options of an image placeholder give them. */
interface GivenSize {
  width?: number;
  height?: number;
}

/**
 * The size that the options of an image placeholder give, such as `;w=400;h=200`. Only ebooks read
 * `ebook=50%`, so a compile to Markdown leaves it out.
 *
 * @param options - What follows the name.
 * @returns The sides that they give. Nothing for an option that is no size.
 */
function givenSize(options: string): GivenSize | undefined {
  const given = options
    .split(IMAGE_OPTION)
    .slice(1)
    .map((option) => SIZE_OPTION.exec(option.trim()));
  if (given.includes(null)) {
    return undefined;
  }
  const sizes = new Map(given.map((option) => [option![1], Number(option![2])]));
  const [width, height] = [sizes.get('w'), sizes.get('h')];
  return { ...(width === undefined ? {} : { width }), ...(height === undefined ? {} : { height }) };
}

/** A side in the ratio of an image, in whole points. The thinnest is one point. */
const inRatio = (side: number, own: number, other: number): number =>
  Math.max(1, Math.round((side * other) / own));

/**
 * A size with both of its sides. Where a placeholder gives one alone, the other keeps the ratio of
 * the image.
 *
 * @returns The size. Nothing where the file of the image gives no size of its own.
 * @throws Error When the read of the image fails, as the files give it.
 */
async function wholeSize(
  input: ImageInput,
  image: CompiledImage,
  { width, height }: GivenSize,
): Promise<Size | undefined> {
  if (width !== undefined && height !== undefined) {
    return { width, height };
  }
  const own = ownSize(await imageBytes(input, image));
  if (!own) {
    return undefined;
  }
  return width === undefined
    ? { width: inRatio(height!, own.height, own.width), height: height! }
    : { width, height: inRatio(width, own.width, own.height) };
}

/**
 * `<$img:name>` refers to the binder's image with that title: the first from the top of the
 * binder, or the one a document link on the placeholder goes to. Only png, jpg, gif, tiff, bmp
 * and pdf files are images. A name that is no image in the binder is the path of an image
 * file, and the compile leaves one that is neither as written.
 *
 * An image with a size is a reference, whose definition gives the size. One with no size is in its
 * place, with the name of its file as its text. A width or a height alone reads the image, for its
 * other side.
 *
 * @throws Error When the look for the file or the read of it fails, as the files give it.
 */
export async function imagePlaceholder(
  input: ImageInput,
  argument: string,
  linked?: BinderItem,
): Promise<Value> {
  const name = imageName(argument);
  const image = binderImage(input, name, linked) ?? (await imageAtPath(input, name));
  if (!image) {
    return undefined;
  }
  const given = givenSize(argument.slice(name.length));
  if (!given) {
    return unsupported(
      `the size of <$img:${argument}>`,
      'Give the width and the height in whole points above 0, such as ;w=400;h=200',
      'placeholders-pages/image-size',
    );
  }
  // A file that the list names may not be here to read, so the list checks no size.
  const isList = imageSourceOf(input).isList === true;
  const hasSize = !isList && (given.width !== undefined || given.height !== undefined);
  const size = hasSize ? await wholeSize(input, image, given) : undefined;
  if (hasSize && !size) {
    return unsupported(
      `the other side of <$img:${argument}>, whose image file gives no size`,
      'Give both the width and the height, such as ;w=400;h=200',
      'placeholders-pages/image-size',
    );
  }
  const written = size ? imageReference({ ...image, size }) : imageInPlace(image);
  return BoundText.marked(written, { kind: 'image-tag' });
}

function binderImage(
  input: ImageInput,
  title: string,
  linked?: BinderItem,
): CompiledImage | undefined {
  const { project } = input;
  const image =
    linked && isImage(linked)
      ? linked
      : flatten(project.binder).find((item) => isImage(item) && item.title === title);
  if (!image) {
    return undefined;
  }
  return { ...binderImageFile(project, image), name: title };
}

/**
 * The image file that a path names: `~` is the home folder, and a relative path is from the folder
 * the project is in. It looks at no file.
 *
 * @param input - The model as the compile reads it, with its image source.
 * @param written - The path as written.
 * @returns The path, resolved. None for a file that is no image by its extension, and for a path
 *   from a home folder that the source does not have.
 */
export function imageFileAt(input: ImageNaming, written: string): string | undefined {
  const from = fileAt(input, written);
  return from !== undefined && isImageExtension(path.extname(from).slice(1)) ? from : undefined;
}

/** The image file that a path names, as the compile writes a linked image, where one is there. */
async function imageAtPath(input: ImageInput, written: string): Promise<CompiledImage | undefined> {
  const from = imageFileAt(input, written);
  const found = from && (await foundAt(imageSourceOf(input).reads, from));
  if (found && !found.isDirectory()) {
    const file = path.basename(from);
    return { name: path.basename(file, path.extname(file)), file, from };
  }
  return undefined;
}
