/** The blocks that the ingest reads from a repository's file. */
import { itemComment, MarkdownError } from './markdown-tree.ts';
import type { Block, TextBlock } from './markdown-tree.ts';

/** A block of a repository's file, which holds text. The comment that starts an item stops. */
function fileBlock(block: Block): TextBlock {
  if (block.kind === 'item') {
    throw new MarkdownError(`"${itemComment(block.item, block.seal)}" has no place.`);
  }
  return block;
}

/**
 * The blocks of a repository's file, which all hold text. The comment that starts an item is a mark
 * of the text form that an export writes. In a file it has no place, and stops.
 */
export const fileBlocks = (blocks: readonly Block[]): TextBlock[] => blocks.map(fileBlock);
