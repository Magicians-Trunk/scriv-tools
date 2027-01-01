/**
 * Bold and italic as Scrivener writes them: in the font's bold, italic or bold-italic face, which
 * its font table lists by its PostScript name, with `\b` and `\i` as well. Scrivener writes
 * them so from `\cocoartf1671` on (the Novel starter's `\f4\b` in Helvetica-Bold, the APA
 * starter's `\f2\i` in Helvetica-Oblique). Older RTF (`\cocoartf1561` and before) set `\b` on
 * the regular face: in the Short Story starter (`ss-fix.scriv`, document F8F9FDEF, line 68 of
 * its `content.rtf`), `\b Project and author name:` is in Helvetica, and its table lists no bold
 * face. The writer always writes the face. Text it keeps as its RTF wrote it keeps its form.
 */
import { isDrawn, same } from './rich-text.ts';
import type { CharacterFormat, Font, RichDocument, Run } from './rich-text.ts';

/** A family's faces: regular, bold, italic and bold italic, none where it has no such face. */
type Faces = readonly [string, string | undefined, string | undefined, string | undefined];

/**
 * The families Scrivener's own RTF writes, each face named as macOS names it: what its font
 * manager gives each regular face for bold and italic, which agrees with every face the fixtures
 * and Scrivener's starters list. A family with no face for a look (Lucida Grande has no italic)
 * keeps the face it has, as does a font not here, with `\b` or `\i` on it. Monaco has one face, and
 * Scrivener names Courier Prime by one, so neither is here. A family with no bold italic face
 * takes its nearest: Lucida Grande its bold one, and Didot its italic one. Scrivener 3.5.2 wrote
 * them so (`sitting-results/text/faces-to-change.rtf`).
 */
const FAMILIES: readonly Faces[] = [
  ['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique', 'Helvetica-BoldOblique'],
  ['ArialMT', 'Arial-BoldMT', 'Arial-ItalicMT', 'Arial-BoldItalicMT'],
  ['Menlo-Regular', 'Menlo-Bold', 'Menlo-Italic', 'Menlo-BoldItalic'],
  [
    'TimesNewRomanPSMT',
    'TimesNewRomanPS-BoldMT',
    'TimesNewRomanPS-ItalicMT',
    'TimesNewRomanPS-BoldItalicMT',
  ],
  ['Times-Roman', 'Times-Bold', 'Times-Italic', 'Times-BoldItalic'],
  ['Palatino-Roman', 'Palatino-Bold', 'Palatino-Italic', 'Palatino-BoldItalic'],
  ['Baskerville', 'Baskerville-Bold', 'Baskerville-Italic', 'Baskerville-BoldItalic'],
  [
    'CenturySchoolbook',
    'CenturySchoolbook-Bold',
    'CenturySchoolbook-Italic',
    'CenturySchoolbook-BoldItalic',
  ],
  ['Cochin', 'Cochin-Bold', 'Cochin-Italic', 'Cochin-BoldItalic'],
  ['Optima-Regular', 'Optima-Bold', 'Optima-Italic', 'Optima-BoldItalic'],
  ['Didot', 'Didot-Bold', 'Didot-Italic', 'Didot-Italic'],
  ['Courier', 'Courier-Bold', 'Courier-Oblique', 'Courier-BoldOblique'],
  ['CourierNewPSMT', 'CourierNewPS-BoldMT', 'CourierNewPS-ItalicMT', 'CourierNewPS-BoldItalicMT'],
  ['LucidaGrande', 'LucidaGrande-Bold', undefined, 'LucidaGrande-Bold'],
  ['MyriadPro-Regular', 'MyriadPro-Bold', 'MyriadPro-It', 'MyriadPro-BoldIt'],
  // As compile formats that Scrivener wrote hold them: `\b` in Cousine-Bold and `\i` in
  // Cousine-Italic.
  ['Cousine', 'Cousine-Bold', 'Cousine-Italic', 'Cousine-BoldItalic'],
];

/** Each face by its name: its family's faces, and the first look that it is for. */
const FACES = new Map(
  FAMILIES.flatMap((faces) =>
    faces.flatMap((name, at) =>
      name === undefined || faces.indexOf(name) !== at ? [] : [[name, { faces, at }] as const],
    ),
  ),
);

/**
 * The format in the face its bold and italic call for: a look it does not set is as its font's
 * face has it. The face is the font the tables list by that name, else the font renamed.
 *
 * @param format - A run's character formatting.
 * @param fonts - The fonts the document's tables list.
 * @returns The format in that face, or the format itself where its font has none for its look.
 */
export function inFace(format: CharacterFormat, fonts: readonly Font[]): CharacterFormat {
  const { font } = format;
  const known = font && FACES.get(font.name);
  if (!known) {
    return format;
  }
  const bold = format.bold ?? (known.at & 1) === 1;
  const italic = format.italic ?? (known.at & 2) === 2;
  const name = known.faces[(bold ? 1 : 0) + (italic ? 2 : 0)];
  if (name === undefined || name === font.name) {
    return format;
  }
  return { ...format, font: fonts.find((listed) => listed.name === name) ?? { ...font, name } };
}

/** A format in its face, with only what it turns on: text after an italic word says that it has none. */
const shownLook = (format: CharacterFormat, fonts: readonly Font[]) =>
  Object.fromEntries(Object.entries(inFace(format, fonts)).filter(([, value]) => value !== false));

/**
 * Whether two formats look the same. A file holds bold text in the bold face of its font, where a
 * style's look can say only bold.
 *
 * @param one - A format.
 * @param other - The other format.
 * @param fonts - The fonts the document's tables list.
 */
export const isSameLook = (
  one: CharacterFormat,
  other: CharacterFormat,
  fonts: readonly Font[],
): boolean => same(shownLook(one, fonts), shownLook(other, fonts));

/**
 * The format with no bold, italic, underline or strike of its own, in its family's regular face, and
 * all else as it is: the look that new text takes from text beside it. New text says for itself
 * whether it has each of them.
 *
 * @param format - The formatting of the text beside it.
 * @param fonts - The fonts the document's tables list.
 * @returns The format without them, or the format itself where it has none on.
 */
export function withoutLooks(
  format: CharacterFormat,
  fonts: readonly Font[] = [],
): CharacterFormat {
  const { bold, italic, underline, strike, ...rest } = format;
  if (!bold && !italic && !isDrawn(underline) && !isDrawn(strike)) {
    return format;
  }
  const { font } = inFace({ ...rest, bold: false, italic: false }, fonts);
  return { ...rest, ...(font ? { font } : {}) };
}

/**
 * The document with every run in the face its look calls for, by the tables' `fonts`. Runs next
 * to each other in one face and look are one, as the file writes them: bold turned off in a bold face
 * is the regular face, as the text after it may be already.
 */
export function documentInFaces(document: RichDocument, fonts: readonly Font[]): RichDocument {
  const faced = (runs: Run[]) =>
    runs.reduce<Run[]>((joined, { text, format }) => {
      const face = inFace(format, fonts);
      const last = joined.at(-1);
      if (last && same(last.format, face)) {
        last.text += text;
      } else {
        joined.push({ text, format: face });
      }
      return joined;
    }, []);
  return {
    ...document,
    paragraphs: document.paragraphs.map((paragraph) => ({
      ...paragraph,
      ...(paragraph.marker ? { marker: faced(paragraph.marker) } : {}),
      content: faced(paragraph.content),
      end: { ...paragraph.end, format: inFace(paragraph.end.format, fonts) },
    })),
  };
}
