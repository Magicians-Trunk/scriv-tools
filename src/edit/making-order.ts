/** The order that makes edits whose places are all in one document, as it stands before the first. */
import type { DocumentEdit } from './editable.ts';

/** Where an edit acts, so the library can make edits from a document's end, and after others. */
function position(edit: DocumentEdit): number {
  if (edit.kind === 'comment') {
    return -1;
  }
  if (edit.kind === 'insert') {
    return edit.at * 2;
  }
  if (edit.kind === 'table' || edit.kind === 'paragraphs') {
    return edit.first * 2 + (edit.count > 0 ? 1 : 0);
  }
  return (edit.kind === 'remove' ? edit.first : edit.paragraph) * 2 + 1;
}

/** An edit to a stretch of a paragraph's text. */
type RangeEdit = Extract<DocumentEdit, { start: number }>;

/** A stretch of a note goes by the note's text, so it moves nothing in the paragraph's. */
const isRange = (edit: DocumentEdit): edit is RangeEdit =>
  'start' in edit && !(edit.kind === 'character' && edit.piece !== undefined);

/**
 * Edits in the order that makes them, all of whose places are in the document as it stands before
 * the first. The order runs from the end of the document back, and within a paragraph, from the
 * end of its text back, so no edit moves what a later one names. Of two that start at one place, the
 * one that reaches further comes first. Other edits in a paragraph keep their turn.
 */
export function inMakingOrder(edits: readonly DocumentEdit[]): DocumentEdit[] {
  const sorted = edits.toSorted((a, b) => position(b) - position(a));
  const ranges = Map.groupBy(sorted.filter(isRange), ({ paragraph }) => paragraph);
  for (const held of ranges.values()) {
    held.sort((a, b) => b.start - a.start || b.end - a.end);
  }
  return sorted.map((edit) => (isRange(edit) ? ranges.get(edit.paragraph)!.shift()! : edit));
}
