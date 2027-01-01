/** The settings that shaped each range of an item's compiled text, from the marks of the compile. */
import { ofKind } from '../rtf/bound-marks.ts';
import type { MarkOf, Range } from '../rtf/bound-marks.ts';
import type { Shaped, Shaper } from '../rtf/shaper.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { marksOf } from '../rtf/mark-index.ts';

/** A range of a piece of compiled text, and the settings that shaped it. */
export type ShapedRange = Omit<Shaped, 'kind'>;

/**
 * The shaped ranges of each item's pieces, by its binder ID. Each list goes with the piece at the
 * same place in `BoundText.sections`, and counts its offsets from the start of the piece.
 */
export type SectionShapes = Map<string, ShapedRange[][]>;

/** The settings of a link to another item. */
const LINK: Shaper = { settings: ['text-to-markdown/links'] };

/** The settings of the list that `<$toc>` writes. */
const CONTENTS: Shaper = {
  settings: [
    'table-of-contents/generate',
    'table-of-contents/depth',
    'table-of-contents/flat',
    'table-of-contents/bold-top-level',
  ],
};

/** A mark as a shaped range, cut to a piece and counted from its start. */
const within = (piece: Range, { start, end }: Range, by: Shaper, isAround?: true): ShapedRange => ({
  start: Math.max(start, piece.start) - piece.start,
  end: Math.min(end, piece.end) - piece.start,
  by,
  ...(isAround ? { isAround } : {}),
});

/** Whether the compile writes an end of a link as part of a link, and not as plain text. */
const isWritten = ({ start, end }: MarkOf<'link'>) => start < end;

/**
 * The settings that shaped each range of each item's pieces.
 *
 * @param written - The compiled text, from a compile with `keepsShapers`.
 */
export function sectionShapes(written: BoundText): SectionShapes {
  const marks = marksOf(written);
  const shapes: SectionShapes = new Map();
  const pieces = written.marks.filter(ofKind('section')).toSorted((a, b) => a.start - b.start);
  for (const piece of pieces) {
    const ranges = [
      ...marks
        .of('shaped')
        .touching(piece)
        .map((mark) => within(piece, mark, mark.by, mark.isAround)),
      ...marks
        .of('link')
        .touching(piece)
        .filter(isWritten)
        .map((mark) => within(piece, mark, LINK)),
      ...marks
        .of('contents')
        .touching(piece)
        .map((mark) => within(piece, mark, CONTENTS)),
    ];
    shapes.set(piece.item, [...(shapes.get(piece.item) ?? []), ranges]);
  }
  return shapes;
}
