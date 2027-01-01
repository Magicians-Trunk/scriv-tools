import { hexBytes } from '../project/files.ts';
import { readRtfSyntax } from './rtf-syntax.ts';
import type { RtfToken } from './rtf-syntax.ts';
import { escapeText, firstWord, nestedText } from './rtf-text.ts';
import type { Picture } from './rich-text.ts';

/** The word of the group that Scrivener keeps an embedded PDF in. */
const PDF_GROUP = 'scrivenerpdf';

/** The groups that hold an embedded picture. */
export const PICTURE_GROUPS: ReadonlySet<string | undefined> = new Set([
  'shppict',
  'pict',
  PDF_GROUP,
]);

/** The extension of each kind of picture RTF names. */
const PICTURE_KINDS: Record<string, string> = {
  jpegblip: 'jpg',
  pngblip: 'png',
  [PDF_GROUP]: 'pdf',
};

/** The words of the groups that give a picture's file name. */
const FILE_NAMES = new Set<string | undefined>(['nisusfilename', 'pdffilename']);

/** The group that gives a new picture's file name, in the escapes of any text of RTF. */
export const pictureNameGroup = (name: string): string =>
  `{\\*\\nisusfilename ${escapeText(name, 'first')}}`;

/**
 * A picture's file name and extension, as far as its RTF says.
 *
 * @param tokens - The tokens of the picture's group.
 * @param unicodeSkip - The `\uc` in effect before it.
 */
export function pictureFile(tokens: RtfToken[], unicodeSkip = 1): Partial<Picture> {
  const file: Partial<Picture> = {};
  for (const token of tokens) {
    if (token.kind === 'control' && PICTURE_KINDS[token.word]) {
      file.extension = PICTURE_KINDS[token.word]!;
    } else if (token.kind === 'group' && FILE_NAMES.has(firstWord(token))) {
      file.name = nestedText(token.tokens.slice(1), unicodeSkip).trim();
    } else if (token.kind === 'group') {
      Object.assign(file, pictureFile(token.tokens, unicodeSkip));
    }
  }
  return file;
}

/** The hex digits a picture's RTF holds, after the word that says what it is. */
function pictureHex(tokens: RtfToken[], within = false): string {
  let hex = '';
  let started = within;
  for (const token of tokens) {
    if (token.kind === 'group') {
      hex += pictureHex(token.tokens, started && !token.ignorable);
    } else if (token.kind === 'control' && PICTURE_KINDS[token.word]) {
      started = true;
    } else if (token.kind === 'text' && started) {
      hex += token.text;
    }
  }
  return hex;
}

/** A picture's file, from its RTF. */
export function pictureBytes({ rtf }: Picture): Uint8Array {
  return hexBytes(pictureHex(readRtfSyntax(rtf)).replaceAll(/\s/g, ''));
}

/** The twips in a point. */
const TWIPS = 20;

/** The number that a picture's RTF gives with one of its words, such as `picw`. */
function pictureNumber(tokens: RtfToken[], word: string): number | undefined {
  for (const token of tokens) {
    const found =
      token.kind === 'group'
        ? pictureNumber(token.tokens, word)
        : token.kind === 'control' && token.word === word
          ? token.parameter
          : undefined;
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

/** A picture's width and height, in points. */
export interface PictureSize {
  width: number;
  height: number;
}

/**
 * The size that a picture shows at, where that is not its own size of a point for each pixel. It is
 * nothing where the picture's RTF gives no size.
 */
export function shownSize({ rtf }: Picture): PictureSize | undefined {
  const tokens = readRtfSyntax(rtf);
  const [width, height] = (['w', 'h'] as const).map((side) => ({
    own: pictureNumber(tokens, `pic${side}`),
    shown: Math.round((pictureNumber(tokens, `pic${side}goal`) ?? Number.NaN) / TWIPS),
  }));
  const sides = [width!, height!];
  const known = sides.every(({ own, shown }) => own !== undefined && !Number.isNaN(shown));
  return known && sides.some(({ own, shown }) => shown !== own)
    ? { width: width!.shown, height: height!.shown }
    : undefined;
}
