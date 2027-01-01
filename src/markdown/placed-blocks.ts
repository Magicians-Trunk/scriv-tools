/** Whether a project has a place for a block of Markdown. */
import type { RootContent } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { fileBlocks } from './file-blocks.ts';
import { blocksOf, orStop } from './markdown-tree.ts';
import type { Notes } from './markdown-tree.ts';
import { UNSTYLED } from './styled-text.ts';

/**
 * Whether a top-level block has a place in a project. An HTML tag has one in the places of `typed`,
 * whose text is raw markup.
 */
export function isPlaced(
  node: RootContent,
  notes: Notes,
  typed: readonly BlockPlace[] = [],
): boolean {
  let placed = true;
  orStop(
    () => fileBlocks(blocksOf(node, notes, { ...UNSTYLED, typed })),
    () => {
      placed = false;
    },
  );
  return placed;
}
