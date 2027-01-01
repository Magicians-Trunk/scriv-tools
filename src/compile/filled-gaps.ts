/** The empty lines between paragraphs of which the compile left one empty as it filled them in. */
import { ofKind } from '../rtf/bound-marks.ts';
import type { ParagraphPlace } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';

/** The offsets of the places of one kind, in order. */
const placesOf = ({ marks }: BoundText, kind: ParagraphPlace['at']): number[] =>
  marks
    .filter(ofKind('paragraph-place'))
    .filter(({ at }) => at === kind)
    .map(({ start }) => start)
    .toSorted((a, b) => a - b);

/** The places of the paragraphs with no text. The place of a table of contents gets its text later. */
function emptyPlaces(bound: BoundText): Set<number> {
  const ends = new Set(placesOf(bound, 'end'));
  const contents = new Set(bound.marks.filter(ofKind('contents')).map(({ start }) => start));
  return new Set(
    placesOf(bound, 'start').filter((place) => ends.has(place) && !contents.has(place)),
  );
}

/**
 * Takes out each empty line that the conversion of rich text set beside a paragraph that a
 * placeholder or a replacement left empty. Scrivener 3.5.2 fills the paragraphs in first, and sets no
 * empty line beside an empty paragraph.
 *
 * @param bound - The text, with its placeholders and replacements done.
 * @returns The text, with none of the marks of its paragraphs' places left.
 */
export function withoutFilledGaps(bound: BoundText): BoundText {
  const gaps = placesOf(bound, 'gap');
  const empty = gaps.length > 0 ? emptyPlaces(bound) : new Set<number>();
  // A line break stands on each side of a gap.
  const taken = gaps.filter((at) => empty.has(at - 1) || empty.has(at + 1));
  const { text, marks } = bound.edit(taken.map((at) => ({ start: at - 1, end: at, text: '' })));
  return new BoundText(
    text,
    marks.filter(({ kind }) => kind !== 'paragraph-place'),
  );
}
