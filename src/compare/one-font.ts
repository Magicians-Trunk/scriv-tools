/**
 * Versions of one text in one font. A save gives a font to text that has none, so a font that only
 * some versions have is no change of theirs.
 */
import type { Sides } from './page-merge.ts';
import { documentRichText, withFont } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { withoutLooks } from '../rtf/font-faces.ts';
import { plainLookIn } from '../rtf/plain-look.ts';
import { same } from '../rtf/rich-text.ts';
import { formatsOf, hasFont, newTextFont } from '../rtf/text-font.ts';
import type { TextFont } from '../rtf/text-font.ts';

/** The font of a text whose every part has one: its plain text's, or else its first part's. */
function fontIn(text: DocumentText): TextFont {
  const { fonts, paragraphs } = documentRichText(text);
  const [first] = paragraphs.flatMap(formatsOf);
  const look = plainLookIn(text)?.character ?? withoutLooks(first!, fonts);
  const { font, size } = { ...newTextFont(), ...look };
  return { font, size };
}

/**
 * What gives a font to each version of a text that has none in a part of it: the font that the other
 * versions have. It changes nothing where no version has a font throughout. Neither does it where
 * they have more than one, and none of them is the font that a save gives by default.
 *
 * @param texts - The versions of the text.
 * @returns Gives a version in the font.
 */
export function inFontOf(texts: readonly DocumentText[]): (text: DocumentText) => DocumentText {
  const worded = texts.filter(({ paragraphs }) => paragraphs.length > 0);
  const fonted = worded.filter((text) => hasFont(documentRichText(text)));
  if (fonted.length === worded.length) {
    return (text) => text;
  }
  const [first, ...others] = fonted.map(fontIn);
  const given = others.every((other) => same(other, first)) ? first : newTextFont();
  const isGiven = given && [first, ...others].some((each) => same(each, given));
  return (text) => (isGiven && text.paragraphs.length > 0 ? withFont(text, () => given) : text);
}

/** Three versions of a document, with its text and each of its comments in one font. */
export function sidesInOneFont({ base, ours, theirs }: Sides<DocumentText>): Sides<DocumentText> {
  const sides = [base, ours, theirs];
  const inFont = inFontOf(sides);
  const commentsInFont = new Map(
    sides
      .flatMap(({ comments }) => comments)
      .map(({ id }) => [
        id,
        inFontOf(
          sides.flatMap(({ comments }) =>
            comments.filter((held) => held.id === id).map(({ text }) => text),
          ),
        ),
      ]),
  );
  const filled = (document: DocumentText): DocumentText => ({
    ...inFont(document),
    comments: document.comments.map((held) => ({
      ...held,
      text: commentsInFont.get(held.id)!(held.text),
    })),
  });
  return { base: filled(base), ours: filled(ours), theirs: filled(theirs) };
}
