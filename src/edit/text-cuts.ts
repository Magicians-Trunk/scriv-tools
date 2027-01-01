/**
 * Where an edit cuts through a paragraph's nodes, what each cut node keeps, and the look of new
 * text beside a node.
 */
import { formatOf, withoutField } from './edit-styles.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import type { CharacterFormat } from '../rtf/rich-text.ts';

/**
 * The text of a node that an edit can cut part of the way through: plain text, and a placeholder,
 * which the library writes as text and reads again as whatever the cut leaves.
 */
export const cutText = (node: MarkupNode) =>
  node.kind === 'text' || node.kind === 'placeholder' ? markupText([node]) : undefined;

/** Whether a cut here leaves a node whole, or cuts text. */
export function cutsCleanly(node: MarkupNode, offset: number): boolean {
  return cutText(node) !== undefined || offset === 0 || offset === markupText([node]).length;
}

/** Text left of a node after a cut, in the node's formatting: nothing when it has none left. */
export function kept(node: MarkupNode, value: string): MarkupNode[] {
  if (value === '') {
    return [];
  }
  return [
    node.kind === 'text'
      ? { ...node, text: value }
      : { kind: 'text', text: value, format: formatOf(node) },
  ];
}

/** The formatting of the text beside a node, outside it: a link's, without the link. */
export function besideOf(node: MarkupNode): CharacterFormat {
  return node.kind === 'link' ? withoutField(formatOf(node)) : formatOf(node);
}

/**
 * The formatting of new text put beside one of these nodes, outside it. A link's text is in the
 * link's own look, its colour, so beside a link it is that of the text around the link, before it
 * or else after it. Where the link has none beside it, it is the link's, without the link.
 */
export function besideAt(nodes: readonly MarkupNode[], index: number): CharacterFormat {
  const node = nodes[index]!;
  if (node.kind !== 'link') {
    return formatOf(node);
  }
  const around = [nodes[index - 1], nodes[index + 1]].find(
    (other) => other && other.kind !== 'link',
  );
  return besideOf(around ?? node);
}

/**
 * Which nodes hold a range of their text, and how far into them it starts and ends. A range with
 * no length sits at the end of the text before it, or the start of the first text.
 */
export function nodesAround(nodes: readonly MarkupNode[], start: number, end: number) {
  const texts = nodes.map((node) => markupText([node]));
  let total = 0;
  const starts = texts.map((text) => {
    total += text.length;
    return total - text.length;
  });
  const holding = (at: number, first: boolean) => {
    const node = texts.findIndex((text, index) => {
      const edge = starts[index]! + text.length;
      return text !== '' && (first && start !== end ? at < edge : at <= edge);
    });
    return { node, offset: at - starts[node]! };
  };
  return { start: holding(start, true), end: holding(end, false) };
}
