/**
 * The captions of images, read back from a compiled file. The compile writes a caption between the
 * brackets of its image's reference, and the item holds it beside the image or on a line of its
 * own.
 */
import * as path from 'pathe';
import { plainText } from '../compare/text-compare.ts';
import { imageAddress } from '../document/compiled-images.ts';
import { captionEdges } from '../document/unwritten-text.ts';
import { NOTE_ADDRESS } from '../markdown/image-notes.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';

/**
 * An image's reference, with any caption, or a picture in its place, with the name of its file and then
 * the file's address.
 * A bracket in a caption has an escape.
 */
const IMAGE =
  /!\[(?:(?<caption>(?:\\.|[^\]\\\n])*)\]\[[^\]\n]+\]|(?<file>[^\]\n]+)\]\((?<address>[^)\s]+)\))/g;

/** The name that the compile gives a picture with none. */
const GIVEN_NAME = /^Image\d+$/;

/** The place of a note or an image that the item holds, as the Markdown reader takes it. */
export const NOTE_PLACE = `![note](${NOTE_ADDRESS})`;

/** Reads compiled text as paragraphs, beside those that the item holds there. */
export type ReadText = (text: string, held: WrittenParagraph[]) => WrittenParagraph[];

/** The images that a paragraph's pieces hold. */
const imagesIn = ({ text }: WrittenParagraph): Inline[] =>
  text.filter(({ note }) => note === 'picture' || note === 'image');

/** How many images a paragraph's pieces hold. */
const imageCount = (paragraph: WrittenParagraph): number => imagesIn(paragraph).length;

/** Whether a paragraph holds an image, and no more than one. */
const holdsImage = (paragraph: WrittenParagraph): boolean => imageCount(paragraph) === 1;

/** The words of a paragraph, its image aside. */
const wordsOf = ({ text }: WrittenParagraph): string => plainText(text.filter(({ note }) => !note));

/** Where the item holds the caption of an image. */
interface HeldCaption {
  /** The image's place among the paragraphs. */
  at: number;
  /** The caption's place from the image: beside it, or the paragraph before or after it. */
  from: -1 | 0 | 1;
}

/** Whether a picture in its place in compiled text, by its file, is one that the item holds. */
function isHeld(file: string, held: readonly Inline[]): boolean {
  const { name } = path.parse(file);
  return held.some(
    ({ note, text }) => note === 'picture' && (text === '' ? GIVEN_NAME.test(name) : text === name),
  );
}

/** An image in compiled text. */
interface WrittenImage {
  /** Its place in the text. */
  start: number;
  end: number;
  /** The caption in its reference. A picture in its place takes none. */
  caption?: string | undefined;
}

/** The images in compiled text, in order, but for a picture in its place that the item types. */
const writtenImages = (text: string, held: readonly Inline[]): WrittenImage[] =>
  Array.from(text.matchAll(IMAGE), ({ 0: whole, index, groups }) => ({
    start: index,
    end: index + whole.length,
    caption: groups!.caption,
    file: groups!.file,
    address: groups!.address,
  })).filter(
    ({ file, address }) =>
      file === undefined || (imageAddress({ file }) === address && isHeld(file, held)),
  );

/** The paragraphs whose image the compile writes as a reference, by their places. */
function withReferences(
  shown: readonly WrittenParagraph[],
  written: readonly WrittenImage[],
): Set<number> {
  const places = shown.flatMap((paragraph, at) => imagesIn(paragraph).map(() => at));
  return new Set(places.filter((_, image) => written[image]!.caption !== undefined));
}

/**
 * Where the item holds each caption that the compile writes in an image's reference.
 *
 * @param shown - The paragraphs that the item holds.
 * @param style - The format's captions style, if it has one.
 * @param references - The paragraphs whose image the compile writes as a reference.
 */
function heldCaptions(
  shown: readonly WrittenParagraph[],
  style: string | undefined,
  references: ReadonlySet<number>,
): HeldCaption[] {
  const taken = new Set<number>();
  const isCaption = (at: number) => {
    const line = shown[at];
    return (
      line !== undefined &&
      !taken.has(at) &&
      !line.cell &&
      !line.list &&
      !holdsImage(line) &&
      ((captionEdges(wordsOf(line)).kind === 'line' &&
        (line.style === undefined || line.style === style)) ||
        (line.style !== undefined && line.style === style && wordsOf(line) !== ''))
    );
  };
  return shown.flatMap((line, at): HeldCaption[] => {
    if (!holdsImage(line) || !references.has(at)) {
      return [];
    }
    if (captionEdges(wordsOf(line)).kind === 'beside') {
      return [{ at, from: 0 }];
    }
    const from =
      wordsOf(line).trim() === '' && ([-1, 1] as const).find((each) => isCaption(at + each));
    if (!from) {
      return [];
    }
    taken.add(at + from);
    return [{ at, from }];
  });
}

/** The paragraphs that the item holds, with no caption beside an image or on a line of its own. */
function withoutCaptions(
  shown: readonly WrittenParagraph[],
  held: readonly HeldCaption[],
): WrittenParagraph[] {
  const lines = new Set(held.flatMap(({ at, from }) => (from === 0 ? [] : [at + from])));
  const beside = new Set(held.flatMap(({ at, from }) => (from === 0 ? [at] : [])));
  return shown.flatMap((paragraph, at) => {
    if (lines.has(at)) {
      return [];
    }
    return beside.has(at)
      ? [{ ...paragraph, text: paragraph.text.filter(({ note }) => note) }]
      : [paragraph];
  });
}

/** Pieces between the quotes or brackets that the words of the held caption have. */
function edged(held: string, pieces: readonly Inline[]): Inline[] {
  const { before, after } = captionEdges(held);
  return [
    ...(before > 0 ? [{ text: held.slice(0, before) }] : []),
    ...pieces,
    ...(after > 0 ? [{ text: held.slice(-after) }] : []),
  ];
}

/**
 * A read of compiled text that takes each image as the image that the item holds
 * there, and puts each caption back where the item holds it.
 *
 * @param asRead - Reads compiled text as paragraphs.
 * @param style - The format's captions style, if it has one.
 * @returns The read.
 * @throws {@link EditError} From the read, when an image or a caption came or went, so that the
 *   place of a caption cannot be told.
 */
export const captionedRead =
  (asRead: ReadText, style: string | undefined): ReadText =>
  (text, shown) => {
    const images = shown.flatMap(imagesIn);
    if (images.length === 0 || text.trim() === '') {
      return asRead(text, shown);
    }
    const written = writtenImages(text, images);
    const captions = written.flatMap(({ caption }) => caption || []);
    const held =
      written.length === images.length
        ? heldCaptions(shown, style, withReferences(shown, written))
        : undefined;
    if (captions.length !== held?.length) {
      throw new EditError(
        'An image or the caption of one came or went, so the place of each caption in the document cannot be told.',
      );
    }
    const noted = written.reduceRight(
      (noting, { start, end }) => noting.slice(0, start) + NOTE_PLACE + noting.slice(end),
      text,
    );
    const read = asRead(noted, withoutCaptions(shown, held));
    const found = read.flatMap((paragraph, at) => (holdsImage(paragraph) ? [at] : []));
    const order = shown.flatMap((paragraph, at) => (holdsImage(paragraph) ? [at] : []));
    const placed = [...read];
    for (const [which, { at, from }] of [...held.entries()].toReversed()) {
      const image = found[order.indexOf(at)]!;
      const line = shown[at + from]!;
      const words = { ...line, text: line.text.filter(({ note }) => !note) };
      const pieces = edged(wordsOf(line), asRead(captions[which]!, [words])[0]!.text);
      if (from === 0) {
        placed[image] = { ...placed[image]!, text: [...placed[image]!.text, ...pieces] };
      } else {
        placed.splice(from < 0 ? image : image + 1, 0, { ...line, text: pieces });
      }
    }
    return placed;
  };
