/**
 * RTF written anew: the RTF is read, and the writer writes what it read, with nothing of the source's
 * own spelling. So the same text gives the same RTF, whichever program wrote it before.
 */
import { UnsupportedError } from '../project/unsupported.ts';
import { documentInFaces } from './font-faces.ts';
import { leftOut } from './left-out.ts';
import { readRichText } from './rich-text-reader.ts';
import { withoutForms } from './rich-text-rewrite.ts';
import { writeRichText } from './rich-text-writer.ts';
import { same } from './rich-text.ts';
import type { Font, RichDocument } from './rich-text.ts';
import { inTextFont, newTextFont } from './text-font.ts';

/** The settings that say which program and window wrote the RTF, and nothing of the text. */
const OF_THE_PROGRAM = /^(?:rtf|ansi|ansicpg|mac|pca?|cocoa\w+|view\w+)$/;

/**
 * What a document says: its settings, its lists and its paragraphs, with bold and italic text in the
 * faces of these fonts. The tables of fonts and colors are only the RTF's way to name what the text
 * holds, so a default font is the font that its number names.
 */
function said(document: RichDocument, faces: readonly Font[]) {
  const { settings, fonts, lists, listOverrides, paragraphs } = withoutForms(
    documentInFaces(document, faces),
  );
  const { deff, ...rest } = settings;
  const own = Object.entries(rest).filter(([word]) => !OF_THE_PROGRAM.test(word));
  return {
    settings: Object.fromEntries(own),
    defaultFont: typeof deff === 'number' ? (fonts[deff] ?? deff) : deff,
    lists,
    listOverrides,
    paragraphs,
  };
}

/** A text with no words, with its font where the writer puts it. Any other text is as it was. */
function withFontOfNoWords(document: RichDocument): RichDocument {
  const [font] = document.fonts;
  return document.paragraphs.length === 0 && font
    ? inTextFont(document, { ...newTextFont(), font })
    : document;
}

/** The change that gets past a stop on a text. */
const CORRECTION = 'Take that out of the text, or write it another way';

/**
 * Whether two texts say the same, whichever program wrote the RTF of each.
 *
 * @param one - The RTF of a text.
 * @param other - The RTF of the text to compare it with.
 */
export function saysTheSame(one: string, other: string): boolean {
  if (one === other) {
    return true;
  }
  const [read, compared] = [readRichText(one), readRichText(other)];
  const faces = [...read.fonts, ...compared.fonts];
  return same(said(read, faces), said(compared, faces));
}

/**
 * RTF as the writer writes what the RTF says.
 *
 * @param source - The RTF, whichever program wrote it.
 * @returns The new RTF, which reads as the source does. RTF from here comes back as it is.
 * @throws {@link UnsupportedError} When the source holds something that the new RTF would lose. It
 *   names each such thing.
 */
export function rtfAnew(source: string): string {
  const document = readRichText(source);
  const lost = leftOut(source, document);
  if (lost.length > 0) {
    throw new UnsupportedError(`a new write of RTF that holds ${lost.join(', ')}`, CORRECTION);
  }
  const rtf = writeRichText(withFontOfNoWords(withoutForms(document)));
  const read = readRichText(rtf);
  const [was, now] = [said(document, read.fonts), said(read, read.fonts)];
  const changed = Object.entries(was).flatMap(([part, value]) =>
    same(value, Reflect.get(now, part)) ? [] : [PARTS[part]!],
  );
  if (changed.length > 0) {
    throw new UnsupportedError(
      `a new write of RTF that would change ${changed.join(', ')}`,
      CORRECTION,
    );
  }
  return rtf;
}

/** What each part of a text is, as a stop names it. */
const PARTS: Readonly<Record<string, string>> = {
  settings: 'the settings of the text',
  defaultFont: 'the default font (\\deff)',
  lists: 'the lists',
  listOverrides: 'the numbers of the lists',
  paragraphs: 'the words or their look',
};
