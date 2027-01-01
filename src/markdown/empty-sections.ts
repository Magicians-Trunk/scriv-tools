/**
 * Empty paragraphs under a heading, which Markdown cannot show. Words written under the heading in
 * Markdown fill them, so a section that holds only empty paragraphs can take its first text.
 */
import type { Atom, TextBlock } from './markdown-tree.ts';

/** Whether an atom is something a paragraph holds: words, a break, a note or a picture. */
export const holdsSomething = ({ value, line, note, image, added }: Atom) =>
  value !== '' || line === true || note === true || image === true || added !== undefined;

/** Whether a block can fill an empty paragraph: one outside a table that holds something. */
const fills = ({ shape, atoms }: TextBlock) => shape.kind !== 'cell' && atoms.some(holdsSomething);

/** The places after `from` and before `to`. */
const between = (from: number, to: number) =>
  Array.from({ length: to - from - 1 }, (_, step) => from + 1 + step);

/**
 * Pairs new blocks with the empty paragraphs they fill. Between a heading and the next paragraph
 * paired in `pairs`, each new block that can fill one takes the next empty paragraph there, in
 * order, so it stands in that paragraph's place and not after it.
 *
 * @param pairs - The place in the paragraphs that each block came from, which this adds to.
 * @param blocks - The blocks Markdown gave.
 * @param count - How many paragraphs the Markdown came from.
 * @param shownAt - The places of the paragraphs Markdown shows. Each other is an empty one.
 */
export function fillEmptySections(
  pairs: Map<number, number>,
  blocks: readonly TextBlock[],
  count: number,
  shownAt: readonly number[],
): void {
  const shown = new Set(shownAt);
  const paired = [...pairs].toSorted(([a], [b]) => a - b);
  paired.forEach(([block, at], index) => {
    if (blocks[block]!.shape.kind !== 'heading') {
      return;
    }
    const [nextBlock, nextAt] = paired[index + 1] ?? [blocks.length, count];
    const empty = between(at, nextAt).filter((place) => !shown.has(place));
    const fresh = between(block, nextBlock).filter((each) => fills(blocks[each]!));
    for (const [step, each] of fresh.slice(0, empty.length).entries()) {
      pairs.set(each, empty[step]!);
    }
  });
}
