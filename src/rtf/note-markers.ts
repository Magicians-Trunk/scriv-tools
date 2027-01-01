/** The markers of a text's footnotes, given other labels. */
import { ofKind } from './bound-marks.ts';
import { BoundText } from './bound-text.ts';

/**
 * A text with other markers for its footnotes, in the text and at the start of each definition.
 *
 * @param bound - The text.
 * @param markers - The new marker of each footnote, by the one it has. A footnote left out keeps its own.
 *   None that has its definition in the text is left out.
 */
export function withNoteMarkers(bound: BoundText, markers: ReadonlyMap<string, string>): BoundText {
  const places = [
    ...bound.marks.filter(ofKind('note')),
    ...bound.marks
      .filter(ofKind('definition'))
      .map(({ start, marker }) => ({ start, end: start + marker.length })),
  ].toSorted((a, b) => a.start - b.start);
  const edits = places.flatMap(({ start, end }) => {
    const was = bound.text.slice(start, end);
    const text = markers.get(was);
    return text === undefined || text === was ? [] : [{ start, end, text }];
  });
  if (edits.length === 0) {
    return bound;
  }
  const { text, marks } = bound.edit(edits);
  return new BoundText(
    text,
    marks.map((mark) =>
      mark.kind === 'definition' ? { ...mark, marker: markers.get(mark.marker)! } : mark,
    ),
  );
}
