/**
 * The blocks that come in where the styles of a format write the line break that ends a list or a
 * quote, for Markdown that is read with no compile of the item.
 */
import type { CompileFormat } from '../compile/compile-format.ts';
import { linesOf } from '../document/paragraph-spacing.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { endBreaks, endsLists } from './compile-writing.ts';
import { listRuns, unstyledMixes } from './list-blocks.ts';
import type { TextBlock } from './markdown-tree.ts';
import type { StyleRoles } from './style-mapping.ts';

/** Which styles of a format write a line break after their text. */
export interface StyleEnds {
  /** Whether a list style does. */
  lists: boolean;
  /** Whether the style of quotes does, and the format leaves its space to each paragraph. */
  quotes: boolean;
}

/** Which styles of a format write a line break after their text. None where no format is there. */
export function styleEnds(format: CompileFormat | undefined, roles: StyleRoles): StyleEnds {
  if (!format?.paragraphSpacing) {
    return { lists: false, quotes: false };
  }
  const quote = format.styles.get(roles.quote ?? '');
  const isSpaced = linesOf(quote?.spacing).after > 0;
  return {
    lists: endsLists(format, roles),
    quotes: endBreaks(quote?.suffix ?? '') > 0 && !isSpaced,
  };
}

/** The paragraph that a block came from, if any, by the block's place. */
type WasAt = (at: number) => WrittenParagraph | undefined;

/** Whether a list item is new, or has another mark or depth than it had. */
function isOtherItem({ shape }: TextBlock, was: WrittenParagraph | undefined): boolean {
  return (
    shape.kind === 'list' &&
    (was?.list?.ordered !== shape.ordered || was.list.level !== shape.level)
  );
}

/** Whether a block is a quote in the style of quotes, in no list. */
const isPlainQuote = (block: TextBlock | undefined): boolean =>
  block?.shape.kind === 'quote' &&
  block.shape.alert === undefined &&
  block.shape.inList === undefined &&
  block.style === undefined;

/**
 * The blocks of an item, where the style of a list or a quote ends its text. Each item of a list that
 * changed takes no style where the style would write its line break between the items. The last
 * paragraph of a new quote has no space, which would write the quote's mark on the empty line.
 *
 * @param blocks - The blocks.
 * @param before - The paragraphs that the blocks came from.
 * @param pairs - The place in them that each block came from, if any.
 * @param ends - Which styles end their text.
 * @param roles - Which style means what.
 */
export function endedByStyles(
  blocks: readonly TextBlock[],
  before: readonly WrittenParagraph[],
  pairs: ReadonlyMap<number, number>,
  ends: StyleEnds,
  roles: StyleRoles,
): TextBlock[] {
  const was: WasAt = (at) => before[pairs.get(at) ?? -1];
  const changed = new Set(
    listRuns(blocks)
      .filter((run) => run.some((at) => isOtherItem(blocks[at]!, was(at))))
      .flat(),
  );
  const unstyled = ends.lists ? unstyledMixes(blocks, before, pairs) : blocks;
  return blocks.map((block, at) => {
    const isEnd = isPlainQuote(block) && !isPlainQuote(blocks[at + 1]);
    if (ends.quotes && isEnd && was(at)?.style !== roles.quote) {
      return { ...block, linesAfter: 0 };
    }
    return changed.has(at) ? unstyled[at]! : block;
  });
}
