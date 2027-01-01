/** The blocks that an empty paragraph parts from the ones beside them, as the forms of a file read them. */
import type { RootContent } from 'mdast';
import { joinsNext } from './block-space.ts';
import { plainOf } from './block-words.ts';
import type { CompileWriting } from './compile-writing.ts';
import type { TextBlock } from './markdown-tree.ts';
import { spanOf } from './typed-places.ts';

/**
 * Whether a block is an empty line after another one, which is the space between it and the next. An
 * empty line in raw markup is text.
 */
const isSpace = ({ isEmptyLine, raw }: TextBlock) => isEmptyLine === true && raw !== true;

/**
 * The blocks of a node that its form reads, without its empty cells and the space after it. A row can end with fewer cells
 * than the table has, and the compile writes them all.
 */
export const formBlocks = (blocks: readonly TextBlock[]): readonly TextBlock[] =>
  blocks.filter(
    (block) => !isSpace(block) && (block.shape.kind !== 'cell' || plainOf(block) !== ''),
  );

/** Where each node starts that an empty paragraph parts from the node before it. */
export function partedStarts(
  nodes: readonly RootContent[],
  blocks: readonly TextBlock[][],
  raw: readonly boolean[],
  writing: CompileWriting,
): number[] {
  const all = nodes.map((node, at) => ({
    node,
    blocks: blocks[at]!.filter(({ isEmptyLine }) => !isEmptyLine),
    isRaw: raw[at]!,
  }));
  return all
    .slice(1)
    .flatMap((next, at) => (joinsNext(all[at]!, next, writing) ? [spanOf(next.node).start] : []));
}
