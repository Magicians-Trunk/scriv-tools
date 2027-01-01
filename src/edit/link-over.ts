/** A link that goes over words of a paragraph that are in no link. */
import { linkField } from '../rtf/link-target.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { cutNode, inField } from '../rtf/text-links.ts';
import type { TextLink } from '../rtf/text-links.ts';
import { openAfter, transition } from './edit-markers.ts';
import type { Open } from './edit-markers.ts';
import { dropEmptyStyles } from './edit-text.ts';

/**
 * Nodes with one more link in their text. A character style that is open at an end of the link ends
 * there and starts again on the other side, so that the link holds each style of its words whole.
 *
 * @param nodes - The nodes of a paragraph.
 * @param place - Where the link's words start and end in the nodes' text, and where it goes.
 * @param open - What is open where the nodes start.
 */
export function withLinkOver(
  nodes: readonly MarkupNode[],
  { start, end, link }: TextLink,
  open: Open,
): MarkupNode[] {
  const before: MarkupNode[] = [];
  const content: MarkupNode[] = [];
  const after: MarkupNode[] = [];
  let at = 0;
  for (const node of nodes) {
    for (const part of cutNode(node, [start - at, end - at])) {
      const isBefore = at < start || (content.length === 0 && markupText([part]) === '');
      (isBefore ? before : at < end ? content : after).push(part);
      at += markupText([part]).length;
    }
  }
  const from = openAfter(before, open);
  const to = openAfter(content, from);
  const { character: _from, ...outside } = from;
  const { character: _to, ...beyond } = to;
  const inside = [...transition(outside, from, {}), ...content, ...transition(to, beyond, {})];
  const field = linkField(link);
  const made: MarkupNode[] = [
    ...before,
    ...transition(from, outside, {}),
    { kind: 'link', target: link, content: inside.map((node) => inField(node, field)) },
    ...transition(beyond, to, {}),
    ...after,
  ];
  dropEmptyStyles(made, 0, made.length);
  return made;
}
