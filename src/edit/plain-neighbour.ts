/** The paragraph nearest a place whose look new text there takes: its text's, or its own formatting. */
import type { DocumentText } from '../document/document.ts';
import { openAfter, openAtText, opensAt } from './edit-markers.ts';
import type { Open, OpenAt, Paragraph } from './edit-markers.ts';
import { firstText } from './edit-pieces.ts';
import { inTable } from './edit-places.ts';

/** Whether a paragraph can give its look, from what is open where it starts. */
type Fits = (document: DocumentText, index: number, open: Open) => boolean;

/**
 * Whether a paragraph is in no paragraph style. A list item or table cell is not: a paragraph that
 * took its look would be one too. Nor is one with no text.
 */
const isUnstyled: Fits = (document, index, open) => {
  const paragraph = document.paragraphs[index]!;
  return (
    openAtText(document, index, open).paragraph === undefined &&
    !paragraph.format.list &&
    !inTable(paragraph) &&
    firstText(paragraph.content) !== undefined
  );
};

/** Whether the text of a paragraph in no paragraph style starts in no character style too. */
const isPlain: Fits = (document, index, open) =>
  isUnstyled(document, index, open) && openAtText(document, index, open).character === undefined;

/** What is open where each paragraph starts, from one read of the whole document. */
export function readWhole(document: DocumentText): OpenAt {
  const opens = opensAt(document);
  return (paragraph) => opens[paragraph]!;
}

/** The nearest paragraph to a place that fits. The search goes out from the place, and stops there. */
function nearest(
  fits: Fits,
  document: DocumentText,
  at: number,
  before: boolean,
  opens: OpenAt,
): Paragraph | undefined {
  const { paragraphs } = document;
  const distance = (index: number) => Math.abs(index - at) + (before && index >= at ? 1 : 0);
  let ahead = before ? at : at + 1;
  let back = Math.min(ahead - 1, paragraphs.length - 1);
  let aheadOpen = ahead < paragraphs.length ? opens(ahead) : {};
  while (back >= 0 || ahead < paragraphs.length) {
    if (back >= 0 && (ahead >= paragraphs.length || distance(back) <= distance(ahead))) {
      if (fits(document, back, opens(back))) {
        return paragraphs[back];
      }
      back -= 1;
    } else {
      if (fits(document, ahead, aheadOpen)) {
        return paragraphs[ahead];
      }
      aheadOpen = openAfter(paragraphs[ahead]!.content, aheadOpen);
      ahead += 1;
    }
  }
  return undefined;
}

/**
 * The nearest paragraph to a place whose text starts in no style, whose look unstyled text takes.
 * With `before`, the place is just before paragraph `at`, and the paragraph before it is nearest:
 * Scrivener ends the one before it to make a new paragraph, so the one after has no say. Of two
 * as near, the one before wins. Given `opens`, it takes what is open where each paragraph before
 * the place starts from that, and reads each one after it in turn.
 */
export const plainNeighbour = (
  document: DocumentText,
  at: number,
  before = false,
  opens: OpenAt = readWhole(document),
): Paragraph | undefined => nearest(isPlain, document, at, before, opens);

/**
 * The nearest paragraph to the place just before paragraph `at` that is in no paragraph style, whose
 * formatting a new paragraph takes, such as its spacing. Its text can start in a character style,
 * which says nothing of the paragraph.
 */
export const unstyledNeighbour = (
  document: DocumentText,
  at: number,
  opens: OpenAt = readWhole(document),
): Paragraph | undefined => nearest(isUnstyled, document, at, true, opens);
