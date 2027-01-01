/**
 * The sample of a style, or of a part of a section layout, made from its look: one word in a font,
 * with the paragraph's spacing and the markers around the word.
 */
import { readDocumentText } from './document.ts';
import type { DocumentText } from './document.ts';
import { NEW_DOCUMENT } from '../rtf/rich-text-header.ts';
import type { CharacterFormat, ParagraphFormat } from '../rtf/rich-text.ts';
import { writeRichText } from '../rtf/rich-text-writer.ts';

/** The word that each of Scrivener's samples holds. */
const SAMPLE_WORD = 'Attributes';

/** The font of code, which no family of RTF names. */
const CODE_FONT = 'Menlo-Regular';

/** White, which Scrivener lists beside the automatic colour in each sample. */
const WHITE = { red: 255, green: 255, blue: 255 };

/** What a sample looks like. */
export interface SampleLook {
  /** The font's PostScript name. */
  font: string;
  /** Its size, in points. */
  size: number;
  /** Bold, beside a font whose name says so. */
  bold?: boolean;
  /** Italic, beside a font whose name says so. */
  italic?: boolean;
  /** The paragraph's alignment, tabs, indents and spacing. */
  paragraph?: ParagraphFormat;
  /** The markers around the word, in the look that text outside it has. */
  markers?: {
    /** Before the word. */
    open: string;
    /** After the word. */
    close: string;
    /** The font of the markers. */
    font: string;
    /** Their size, in points. */
    size: number;
  };
}

/** The look of characters in a font at a size. */
const characters = (font: string, size: number): CharacterFormat => ({
  font: { name: font, family: font === CODE_FONT ? 'nil' : 'swiss', charset: 0 },
  size,
  color: null,
});

/** The markers of a heading at a level, which also stays on the page of the text after it. */
export const headingMarkers = (level: number, font: string, size: number) => ({
  open: `<$ScrKeepWithNext><$Scr_H::${level}>`,
  close: `<!$Scr_H::${level}>`,
  font,
  size,
});

/** Tab stops at each multiple of a distance, in twips. */
export const tabStops = (first: number, step: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({ position: first + step * index }));

/**
 * The sample of a look.
 *
 * @param look - The look.
 * @returns A document that holds the sample word in it.
 */
export function sampleOf({
  font,
  size,
  bold,
  italic,
  paragraph,
  markers,
}: SampleLook): DocumentText {
  const word: CharacterFormat = {
    ...characters(font, size),
    ...(bold ? { bold } : {}),
    ...(italic ? { italic } : {}),
  };
  const around = markers && characters(markers.font, markers.size);
  const defaultTab = paragraph?.defaultTab;
  const content = [{ text: SAMPLE_WORD, format: word }];
  if (markers && around) {
    content.unshift({ text: markers.open, format: around });
    content.push({ text: markers.close, format: { ...around, ...(bold ? { bold: false } : {}) } });
  }
  return readDocumentText(
    writeRichText({
      settings: { ...NEW_DOCUMENT, ...(defaultTab === undefined ? {} : { deftab: defaultTab }) },
      fonts: [],
      colors: [null, WHITE],
      lists: [],
      listOverrides: [],
      paragraphs: [
        {
          format: { naturalDirection: true, tightenFactor: 0, ...paragraph },
          content,
          end: { kind: 'document', format: content.at(-1)!.format },
        },
      ],
    }),
  );
}
