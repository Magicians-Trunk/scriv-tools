/**
 * The stretches of a compiled block between the texts that the format wrote in it, each with what stands
 * there in the changed file.
 */
import type { BoundText } from '../rtf/bound-text.ts';
import { marksOf } from '../rtf/mark-index.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { HARD_BREAK, SINGLE_RETURN } from './section-layout.ts';

/** A stretch of a block in the compiled text, and what stands there in the changed file. */
export interface PairedStretch {
  /** Where it is in the compiled text. */
  was: BlockPlace;
  /** Where it is in the changed file. */
  now: BlockPlace;
}

/** A single return between two sections, and one before a section that starts with a list. */
const RETURNS: ReadonlySet<string> = new Set([HARD_BREAK, `${HARD_BREAK}${SINGLE_RETURN}`]);

/**
 * Whether the format's text divides a block: it writes a character that shows, or the hard line
 * break of a single return. Empty lines divide blocks, not a block.
 */
export const divides = (text: string) => text.trim() !== '' || RETURNS.has(text);

/** Where each copy of a piece of text starts in a text. */
export function copiesOf(text: string, piece: string): number[] {
  const found: number[] = [];
  for (let at = text.indexOf(piece); at >= 0; at = text.indexOf(piece, at + piece.length)) {
    found.push(at);
  }
  return found;
}

/**
 * The stretches of a block between the texts that the format wrote in it, each with what stands
 * there now. The whole block is one stretch where the format wrote none in it, or where the
 * changed block holds another number of copies of one of them.
 *
 * @param compiled - The last compile's output, with its marks.
 * @param was - The block in the compiled text.
 * @param markdown - The compiled file, as it is now.
 * @param now - The block in it.
 */
export function stretchesBetween(
  compiled: BoundText,
  was: BlockPlace,
  markdown: string,
  now: BlockPlace,
): PairedStretch[] {
  const old = compiled.text.slice(was.start, was.end);
  const said = markdown.slice(now.start, now.end);
  const stretches: PairedStretch[] = [];
  let from = { was: was.start, now: now.start };
  const joins = marksOf(compiled)
    .of('format')
    .touching(was)
    .map(({ start, end }) => ({ start: Math.max(start, was.start), end: Math.min(end, was.end) }))
    .filter(({ start, end }) => start < end && divides(compiled.text.slice(start, end)))
    .toSorted((a, b) => a.start - b.start);
  for (const { start, end } of joins) {
    const text = compiled.text.slice(start, end);
    const copies = copiesOf(old, text);
    const held = copiesOf(said, text);
    const at = held[copies.indexOf(start - was.start)];
    if (copies.length !== held.length || at === undefined || now.start + at < from.now) {
      return [{ was, now }];
    }
    stretches.push({
      was: { start: from.was, end: start },
      now: { start: from.now, end: now.start + at },
    });
    from = { was: end, now: now.start + at + text.length };
  }
  return [
    ...stretches,
    { was: { start: from.was, end: was.end }, now: { start: from.now, end: now.end } },
  ];
}
