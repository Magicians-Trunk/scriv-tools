/** The Markdown of one block of a file, with its soft wraps joined and its links by address. */
import type { Nodes } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { namedDefinition } from './link-references.ts';
import { withWrapsJoined } from './soft-wraps.ts';
import type { SoftWrap } from './soft-wraps.ts';
import { spanOf } from './typed-places.ts';
import { webPictureText } from './web-pictures.ts';

/**
 * Each link and picture under a node that names a definition, as the place that the compile writes
 * otherwise and what it writes there. The project holds each by its address.
 *
 * @param node - The node.
 * @param from - Where the text that holds the node starts in the file.
 */
export function addressesPut(node: Nodes, from: number): SoftWrap[] {
  if (node.type === 'image' && namedDefinition(node) !== undefined) {
    const { start, end } = spanOf(node);
    return [{ start: from + start, end: from + end, joint: webPictureText(node) }];
  }
  if (!('children' in node)) {
    return [];
  }
  const inside = node.children.flatMap((child) => addressesPut(child, from));
  const last = node.children.at(-1);
  if (node.type !== 'link' || namedDefinition(node) === undefined || last === undefined) {
    return inside;
  }
  const place = { start: from + spanOf(last).end, end: from + spanOf(node).end };
  return [...inside, { ...place, joint: `](${node.url})` }];
}

/**
 * A block's Markdown as the file has it, with each of some places written otherwise: its soft wraps
 * joined, and the address of each link and picture that names a definition. It leaves out those in the text that a
 * layout writes around `inner`.
 */
export function ownText(
  text: string,
  { start, end }: BlockPlace,
  inner: BlockPlace | undefined,
  wraps: readonly SoftWrap[],
  addresses: readonly SoftWrap[],
): string {
  const own = inner ?? { start, end };
  const put = addresses.filter((each) => own.start <= each.start && each.end <= own.end);
  const joined = wraps.filter(
    (wrap) =>
      own.start < wrap.start &&
      wrap.end < own.end &&
      !put.some(({ start: from, end: to }) => from < wrap.end && wrap.start < to),
  );
  const all = [...joined, ...put].toSorted((a, b) => a.start - b.start);
  return withWrapsJoined(text.slice(start, end), start, all);
}
