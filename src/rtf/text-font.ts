/**
 * The font of text that says none. Scrivener ignores a style whose sample has no font, so a write
 * gives each text one, as Scrivener does when it writes such a text itself.
 */
import { NEW_DOCUMENT } from './rich-text-header.ts';
import { same } from './rich-text.ts';
import type { CharacterFormat, Font, RichDocument, RichParagraph } from './rich-text.ts';

/** A font and a size for text that says none. */
export interface TextFont {
  /** The font. */
  font: Font;
  /** Its size in points. */
  size: number;
}

/** Gives the font that text takes. A write asks for it only for a text that has none. */
export type FontOf = () => TextFont;

/** The font that Scrivener writes in a new project, and in a text that it finds with none. */
export const newTextFont: FontOf = () => ({
  font: { name: 'Helvetica', family: 'swiss', charset: 0 },
  size: 12,
});

/** The formats of a paragraph's text: its marker's, its runs' and its end's. */
export const formatsOf = ({ marker = [], content, end }: RichParagraph): CharacterFormat[] => [
  ...[...marker, ...content].map(({ format }) => format),
  end.format,
];

/** Whether each part of rich text has a font. One with no words has it in its table. */
export const hasFont = ({ fonts, paragraphs }: RichDocument): boolean =>
  paragraphs.length > 0
    ? paragraphs.flatMap(formatsOf).every(({ font }) => font !== undefined)
    : fonts.length > 0;

/** The one paragraph of a text with no words, which holds the font at its end. */
const NO_WORDS: RichParagraph = { format: {}, content: [], end: { kind: 'document', format: {} } };

/**
 * Rich text in a font: each part with no font takes it, and the size where it has none too. One with
 * no font table takes the settings of a new document. One with a font table keeps its own, so that a
 * rewrite keeps its header.
 */
export function inTextFont(rich: RichDocument, { font, size }: TextFont): RichDocument {
  const inFont = <T extends { format: CharacterFormat }>(part: T): T =>
    part.format.font ? part : { ...part, format: { size, ...part.format, font } };
  const paragraphs = rich.paragraphs.length > 0 ? rich.paragraphs : [NO_WORDS];
  return {
    ...rich,
    settings: rich.fonts.length > 0 ? rich.settings : { ...NEW_DOCUMENT, ...rich.settings },
    paragraphs: paragraphs.map((paragraph) => ({
      ...paragraph,
      ...(paragraph.marker ? { marker: paragraph.marker.map(inFont) } : {}),
      content: paragraph.content.map(inFont),
      end: inFont(paragraph.end),
    })),
  };
}

/** Whether rich text is lines of words with no formatting but the font that new text takes, or none. */
export function isPlain({ paragraphs }: RichDocument): boolean {
  const plain = newTextFont();
  return (
    paragraphs.every(({ format, marker, row }) => same(format, {}) && !marker && !row) &&
    paragraphs
      .flatMap(formatsOf)
      .every(
        ({ font = plain.font, size = plain.size, ...look }) =>
          same(look, {}) && font.name === plain.font.name && size === plain.size,
      )
  );
}
