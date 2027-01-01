/** The links in the text of a footnote, by their places in it. */
import { linkField } from './link-target.ts';
import type { LinkTarget } from './link-target.ts';
import { markupText } from './markup.ts';
import type { MarkupNode } from './markup.ts';

/** A link in a text: where its words start and end, and where it goes. */
export interface TextLink {
  /** Where its words start in the text. */
  start: number;
  /** Where its words end in the text. */
  end: number;
  /** Where it goes. */
  link: LinkTarget;
}

/** The links that some nodes hold, in order. */
export function textLinks(nodes: readonly MarkupNode[]): TextLink[] {
  const links: TextLink[] = [];
  let start = 0;
  for (const node of nodes) {
    const end = start + markupText([node]).length;
    if (node.kind === 'link') {
      links.push({ start, end, link: node.target });
    }
    start = end;
  }
  return links;
}

/** A node with the field that its format names, or none. */
export function inField(node: MarkupNode, field: string | undefined): MarkupNode {
  if (node.kind === 'link' || !('format' in node)) {
    return node;
  }
  const { field: _, ...format } = node.format;
  return { ...node, format: field === undefined ? format : { ...format, field } };
}

/** A link with another target. */
export const withLinkTarget = (
  link: Extract<MarkupNode, { kind: 'link' }>,
  target: LinkTarget,
): MarkupNode => ({
  ...link,
  target,
  content: link.content.map((node) => inField(node, linkField(target))),
});

/** A node with its text cut at some places, each from the start of the node. */
export function cutNode(node: MarkupNode, places: readonly number[]): MarkupNode[] {
  if (node.kind !== 'text') {
    return [node];
  }
  const { text } = node;
  const cuts = places.filter((at) => at > 0 && at < text.length);
  const edges = [...new Set([0, ...cuts, text.length])].toSorted((one, other) => one - other);
  return edges.slice(1).map((end, at) => ({ ...node, text: text.slice(edges[at], end) }));
}

/** Nodes with these links in their text, in the place of those that they hold. */
export function withTextLinks(
  nodes: readonly MarkupNode[],
  links: readonly TextLink[],
): MarkupNode[] {
  const made: MarkupNode[] = [];
  let last: TextLink | undefined;
  let at = 0;
  for (const node of nodes.flatMap((each) => (each.kind === 'link' ? each.content : [each]))) {
    const from = at;
    const places = links.flatMap(({ start, end }) => [start - from, end - from]);
    for (const part of cutNode(node, places)) {
      const start = at;
      const link = links.find((each) => each.start <= start && start < each.end);
      const written = inField(part, link && linkField(link.link));
      const open = made.at(-1);
      if (link !== undefined && link === last && open?.kind === 'link') {
        open.content.push(written);
      } else {
        made.push(link ? { kind: 'link', target: link.link, content: [written] } : written);
      }
      last = link;
      at += markupText([part]).length;
    }
  }
  return made;
}

/** Nodes with the words of each link that `goes` names in no link. */
export const withoutLinks = (
  nodes: readonly MarkupNode[],
  goes: (target: LinkTarget) => boolean,
): MarkupNode[] =>
  nodes.flatMap((node) =>
    node.kind === 'link' && goes(node.target)
      ? node.content.map((each) => inField(each, undefined))
      : [node],
  );
