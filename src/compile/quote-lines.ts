/**
 * The space inside a quote, where the style of quotes ends the quote in a line break. The space of a
 * paragraph writes the quote's mark on the empty line after it. So each paragraph of the quote has one,
 * and the last has none. A change can give the quote another last paragraph.
 */
import { spaceOfLines } from '../document/paragraph-spacing.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { TextSizes } from '../edit/text-sizes.ts';
import type { SpacedAt } from './paragraph-joins.ts';

/** The place of each paragraph in a style, with whether it is the last one of its quote. */
const endsOf = (
  paragraphs: readonly WrittenParagraph[],
  quote: string,
): Map<WrittenParagraph, boolean> =>
  new Map(
    paragraphs.flatMap((each, at) =>
      each.style === quote ? [[each, paragraphs[at + 1]?.style !== quote] as const] : [],
    ),
  );

/**
 * An item's paragraphs, with the space of an empty line after each one that ends its quote no more, and
 * with no space after each one that ends it now. One that stays what it was keeps its space.
 *
 * @param paragraphs - The item's paragraphs, with those that came.
 * @param held - Those that it held before.
 * @param quote - The style of quotes.
 * @param spacedAt - The empty lines that the compile writes for the space of each paragraph.
 * @param sizes - The size of each paragraph's text.
 * @returns The same paragraphs where nothing changes.
 */
export function withQuoteLines(
  paragraphs: WrittenParagraph[],
  held: readonly WrittenParagraph[],
  quote: string,
  spacedAt: SpacedAt,
  sizes: TextSizes,
): WrittenParagraph[] {
  const [was, now] = [endsOf(held, quote), endsOf(paragraphs, quote)];
  const spaced = paragraphs.map((each, at) => {
    const isEnd = now.get(each);
    const hasSpace = spacedAt(at).after > 0;
    if (isEnd === undefined || was.get(each) === isEnd || hasSpace !== isEnd) {
      return each;
    }
    return { ...each, spaceAfter: isEnd ? 0 : spaceOfLines(1, sizes(quote, each)) };
  });
  return spaced.every((each, at) => each === paragraphs[at]) ? paragraphs : spaced;
}
