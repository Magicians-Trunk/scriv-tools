/**
 * The names of a compile's images, which come last, once the text is final. An embedded picture with
 * no name of its own is `Image1`, `Image2` and so on, in the order of the compile. Each reference to an
 * image has a label of its own.
 */
import type { CompiledImage } from '../document/compiled-images.ts';
import { imageAddress, pictureImage, UNNAMED_IMAGE } from '../document/compiled-images.ts';
import { imageSourceOf } from '../document/image-source.ts';
import type { ImageNaming } from '../document/image-source.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { diskName } from './disk-name.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { ImageName } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { pictureBytes } from '../rtf/rich-text-pictures.ts';

/** The names of images in a text, in order. */
const namesIn = ({ marks }: BoundText): ImageName[] =>
  marks.filter(ofKind('image')).toSorted((a, b) => a.start - b.start);

/** The images that a text names, in order. */
export const imagesIn = (text: BoundText): CompiledImage[] =>
  namesIn(text).map(({ image }) => image);

/** What a text gives of an image: its file's name or address, or the label that `labelOf` gives. */
function namedAs({ image, as }: ImageName, labelOf: (image: CompiledImage) => string): string {
  if (as === 'label') {
    return labelOf(image);
  }
  return as === 'file' ? image.file : imageAddress(image);
}

/** An image that a piece of a compile's text names. */
export interface PieceImage {
  /** The image. */
  image: CompiledImage;
  /** The label of its definition, where the text names it by one. The definition is at the end of the file. */
  label?: string;
}

/** The images that each item's sections of a compiled text name, in order, by the item's binder ID. */
export function sectionImages(text: BoundText): Map<string, PieceImage[]> {
  const names = namesIn(text);
  const sections = text.marks.filter(ofKind('section'));
  const images = new Map<string, PieceImage[]>();
  for (const { item, start, end } of sections) {
    const own = names.filter((name) => start <= name.start && name.end <= end);
    const found = own.map(({ image, as, ...at }): PieceImage =>
      as === 'label' ? { image, label: text.text.slice(at.start, at.end) } : { image },
    );
    if (found.length > 0) {
      images.set(item, [...(images.get(item) ?? []), ...found]);
    }
  }
  return images;
}

/** A text whose names of images are what `nameOf` gives. */
const renamed = (text: BoundText, nameOf: (name: ImageName) => string): BoundText =>
  text.edit(
    namesIn(text).map((name) => ({ start: name.start, end: name.end, text: nameOf(name) })),
  );

/**
 * Names the embedded pictures of a compile that have no name of their own. A picture that comes again
 * has one name, and no two images have names that differ in case alone, since a disk can keep one file
 * for both.
 *
 * @param texts - Every text of the compile, in order.
 * @returns What gives a text its names.
 */
export function pictureNames(texts: readonly BoundText[]): (text: BoundText) => BoundText {
  const images = texts.flatMap(imagesIn);
  const taken = new Set(images.map(({ name }) => name.toLowerCase()));
  const named = new Map<string, CompiledImage>();
  let number = 0;
  for (const { unnamed, picture } of images) {
    if (!unnamed || named.has(picture!.rtf)) {
      continue;
    }
    do {
      number += 1;
    } while (taken.has(`${UNNAMED_IMAGE}${number}`.toLowerCase()));
    named.set(picture!.rtf, pictureImage(`${UNNAMED_IMAGE}${number}`, picture!));
  }
  const imageOf = (image: CompiledImage) =>
    image.unnamed ? named.get(image.picture!.rtf)! : image;
  return ({ text, marks }) =>
    renamed(
      new BoundText(
        text,
        marks.map((mark) =>
          mark.kind === 'image' ? { ...mark, image: imageOf(mark.image) } : mark,
        ),
      ),
      (name) => namedAs(name, (image) => image.name),
    );
}

/**
 * Gives each reference to an image a label of its own, as Scrivener 3.5.2 does: the image's name, then
 * the name with `-1`, `-2` and so on. Labels that differ in case alone are one label in Markdown.
 *
 * @param texts - The texts of one file, in order.
 * @returns The texts, and the image of each label, in order.
 */
export function withImageLabels(texts: readonly BoundText[]): {
  texts: BoundText[];
  defined: [label: string, image: CompiledImage][];
} {
  const taken = new Set<string>();
  const defined: [string, CompiledImage][] = [];
  const labelOf = (image: CompiledImage) => {
    let label = image.name;
    for (let number = 1; taken.has(label.toLowerCase()); number += 1) {
      label = `${image.name}-${number}`;
    }
    taken.add(label.toLowerCase());
    defined.push([label, image]);
    return label;
  };
  return { texts: texts.map((text) => renamed(text, (name) => namedAs(name, labelOf))), defined };
}

/** The bytes of an image's file. */
export async function imageBytes(
  model: ImageNaming,
  { picture, from, inBinder }: CompiledImage,
): Promise<Uint8Array> {
  if (picture) {
    return pictureBytes(picture);
  }
  const reads = inBinder ? model.project.files.promises : imageSourceOf(model).reads;
  return await reads.readFile(from!);
}

/** Whether two images are one: from the same place, or with the same bytes. */
async function isOneImage(
  model: Pick<ScrivenerModel, 'project' | 'imageSource'>,
  a: CompiledImage,
  b: CompiledImage,
): Promise<boolean> {
  if (a.from === b.from && a.picture?.rtf === b.picture?.rtf) {
    return true;
  }
  const [one, other] = await Promise.all([imageBytes(model, a), imageBytes(model, b)]);
  return one.length === other.length && one.every((byte, at) => byte === other[at]);
}

/**
 * What stops the compile where two different images have one file name, since only one can be the
 * file. Names that a disk can take for one, such as two that differ in case alone, are one name.
 *
 * @param model - The model, whose files it reads only where two images share a name.
 * @returns What takes the images of the next text, and stops on the first such image in it.
 */
export function oneImageEach(
  model: Pick<ScrivenerModel, 'project' | 'imageSource'>,
): (text: BoundText) => Promise<void> {
  const files = new Map<string, CompiledImage>();
  return async (text) => {
    for (const image of imagesIn(text).filter(({ unnamed }) => !unnamed)) {
      const file = diskName(image.file);
      const known = files.get(file);
      // A list of the files that the compile reads may not have them here.
      if (known && !imageSourceOf(model).isList && !(await isOneImage(model, known, image))) {
        throw new UnsupportedError(
          `two different images named ${image.file}`,
          'Give one of the two images another name',
        );
      }
      files.set(file, known ?? image);
    }
  };
}
