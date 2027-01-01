/** A code block of Markdown as the paragraphs of a project. */
import type { Code } from 'mdast';
import { fenceLineOf, isLanguage } from './fence-languages.ts';
import { codeShape } from './fence-words.ts';
import type { TextBlock } from './markdown-tree.ts';

/**
 * The paragraphs of a code block: what its fence says, where that is one, and each line of code.
 *
 * @param node - The code block.
 * @param inList - How many list items it stands in, where a list item holds it.
 */
export function codeBlocks(node: Code, inList?: number): TextBlock[] {
  const shape = { ...codeShape(node, isLanguage), ...(inList === undefined ? {} : { inList }) };
  const said = fenceLineOf(node);
  const lines = node.value.split('\n');
  return (said === undefined ? lines : [said, ...lines]).map((value, line) => ({
    kind: 'text',
    shape,
    atoms: [{ value }],
    ...(line === 0 ? { fence: true as const } : {}),
  }));
}
