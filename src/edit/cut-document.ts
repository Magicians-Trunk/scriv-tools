/**
 * A document cut in two at a place, by the edits that leave each half. Each half is the document
 * itself with the other half taken out, so its pictures, notes and looks stay as they are.
 */
import type { DocumentText } from '../document/document.ts';
import { isSpan, markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { Paragraph } from './edit-markers.ts';
import { isPiece } from './edit-pieces.ts';
import type { DocumentEdit } from './editable.ts';

/** A place in a document: a paragraph, and how much of it comes before the place. */
export interface DocumentCut {
  /** The paragraph's index in the document, from 0. The count of paragraphs for the document's end. */
  paragraph: number;
  /** How many characters of its text come before the place. A note takes none. */
  offset: number;
  /** How many of its notes, images and pictures come before the place. */
  notes: number;
}

/** The edits that leave each half of a document, all of which name the document as it is. */
export interface DocumentHalves {
  /** Takes out all that comes after the place. */
  before: DocumentEdit[];
  /** Takes out all that comes before the place. */
  after: DocumentEdit[];
}

/** Whether a piece is no part of the text around it: a note, an image or a picture. */
const isNote = (node: MarkupNode) =>
  isSpan(node) || node.kind === 'image' || node.kind === 'picture';

/** The pieces of a paragraph whole before a place, and how much of the next one is. */
function piecesBefore({ content }: Paragraph, { offset, notes }: DocumentCut) {
  const pieces = content.filter(isPiece);
  const left = { offset, notes };
  let whole = 0;
  for (const piece of pieces) {
    const [kind, size] = isNote(piece)
      ? (['notes', 1] as const)
      : (['offset', markupText([piece]).length] as const);
    if (left[kind] < size) {
      return { pieces, whole, part: isNote(piece) ? 0 : left.offset, size };
    }
    left[kind] -= size;
    whole += 1;
  }
  return { pieces, whole, part: 0, size: 0 };
}

/** An edit that takes out paragraphs, or none where there are none to take out. */
const removing = (first: number, count: number): DocumentEdit[] =>
  count > 0 ? [{ kind: 'remove', first, count }] : [];

/** An edit that takes pieces out of a paragraph, or none where there are none to take out. */
const removingPieces = (paragraph: number, first: number, count: number): DocumentEdit[] =>
  count > 0 ? [{ kind: 'inlines', paragraph, first, count, text: [] }] : [];

/** An edit that takes a stretch of a paragraph's text out. */
const removingText = (paragraph: number, start: number, end: number): DocumentEdit => ({
  kind: 'replace',
  paragraph,
  start,
  end,
  text: [],
});

/**
 * The edits that cut a document in two at a place. A cut at a paragraph's start sends all of it on,
 * and one at its end keeps all of it. So neither half gains an empty paragraph.
 *
 * @param document - The document, which stays as it is.
 * @param at - The place.
 * @returns The edits that leave each half, each half's to make on a copy of the document.
 */
export function cutDocument(document: DocumentText, at: DocumentCut): DocumentHalves {
  const { paragraphs } = document;
  const { paragraph, offset } = at;
  const cut = paragraphs[paragraph];
  const { pieces, whole, part, size } = cut
    ? piecesBefore(cut, at)
    : { pieces: [], whole: 0, part: 0, size: 0 };
  const isStart = whole === 0 && part === 0;
  if (isStart || whole === pieces.length) {
    const first = paragraph + (isStart ? 0 : 1);
    return {
      before: removing(first, paragraphs.length - first),
      after: removing(0, first),
    };
  }
  const isPart = part > 0;
  const kept = whole + (isPart ? 1 : 0);
  return {
    before: [
      ...removing(paragraph + 1, paragraphs.length - paragraph - 1),
      ...(isPart ? [removingText(paragraph, offset, offset - part + size)] : []),
      ...removingPieces(paragraph, kept, pieces.length - kept),
    ],
    after: [
      ...(isPart ? [removingText(paragraph, offset - part, offset)] : []),
      ...removingPieces(paragraph, 0, whole),
      ...removing(0, paragraph),
    ],
  };
}
