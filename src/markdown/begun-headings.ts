/**
 * Where an underlined heading starts after link definitions. The parser reads definitions right
 * before the heading's words as their own nodes, and starts the heading at the first of them. So the
 * heading would hold the definitions too.
 */
import type { Nodes } from 'mdast';

/** Starts each heading that begins in a definition at its own words, in a tree from the parser. */
export function begunHeadings<T extends Nodes>(tree: T): T {
  if (!('children' in tree)) {
    return tree;
  }
  for (const [at, node] of tree.children.entries()) {
    const before = tree.children[at - 1];
    if (
      node.type === 'heading' &&
      before?.type === 'definition' &&
      node.position!.start.offset! < before.position!.end.offset!
    ) {
      node.position!.start = node.children[0]!.position!.start;
    }
    begunHeadings(node);
  }
  return tree;
}
