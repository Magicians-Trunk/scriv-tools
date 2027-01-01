/** The nodes of Preserve Formatting that the compile takes as raw markup. */
import type { ResolvedNode } from './resolve-markup.ts';

/** A node of raw markup: its typed text with no conversion of its look or its marks. */
export function asRaw(node: ResolvedNode): ResolvedNode {
  if (node.kind === 'footnote') {
    return { ...node, content: node.content.map(asRaw) };
  }
  if (node.kind !== 'text' || !node.look) {
    return node;
  }
  return { kind: 'text', text: node.text, ...(node.struck ? { struck: true } : {}) };
}
