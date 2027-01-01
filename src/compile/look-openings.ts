/** The text that a paragraph style in bold or italics writes around its own, for the way back. */
import { lookMarker } from '../document/direct-look.ts';
import type { Opening } from '../markdown/classify-steps.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import { BoundText } from '../rtf/bound-text.ts';
import { writeLooks } from './look-marks.ts';

/** Text of one letter in a style's look, with what the style writes around it: the text on each side. */
function markedSides(before: string, after: string, marker: string): [string, string] {
  const around = `${before}x${after}`;
  const look = { kind: 'look', setting: 'styles/look-unplaced', marker } as const;
  const { text, marks } = writeLooks(
    new BoundText(around, [
      { ...look, start: 0, end: before.length, side: 'open' },
      { ...look, start: before.length, end: before.length + 1 },
      { ...look, start: before.length + 1, end: around.length, side: 'close' },
      { kind: 'typed', escaped: 'all', start: before.length, end: before.length + 1 },
    ]),
  );
  const letter = marks.find(ofKind('typed'))!;
  return [text.slice(0, letter.start), text.slice(letter.end)];
}

/**
 * A paragraph style's text, as the compile writes it with the style's bold and italics: in the
 * marks on each line, whose own text then stands between them.
 *
 * @param opening - The text that the style writes around its own, with no marks.
 * @param model - The model, whose format holds the style.
 * @returns The text with the marks. None for a style with no bold or italics, or with no marks.
 */
export function lookOpenings(opening: Opening, { format }: ScrivenerModel): Opening[] {
  const marker = lookMarker(format.styles.get(opening.style)?.look ?? {});
  if (marker === '') {
    return [];
  }
  const [text, lineEnd] = markedSides(opening.text, opening.lineEnd, marker);
  const [line, closing] = markedSides(opening.line, opening.closing, marker);
  // A run of one paragraph ends on the line that it starts, where a heading's closing hashes stay
  // outside the marks.
  const [, end] = markedSides(opening.text, opening.closing, marker);
  return [...new Set([closing, end])]
    .map((each) => ({ ...opening, text, line, lineEnd, closing: each, marker }))
    .filter((each) => each.text !== opening.text || each.closing !== opening.closing);
}
