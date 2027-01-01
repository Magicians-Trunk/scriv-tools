/** Where the HTML tags in a sentence stand, in the Markdown of a paragraph, a list or a table. */
import type { Html, Nodes } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { meets, spanOf } from './typed-places.ts';

/** The tags among some nodes and the nodes in them, in reading order. */
export const tagsIn = (nodes: readonly Nodes[]): Html[] =>
  nodes.flatMap((node) =>
    node.type === 'html' ? [node] : 'children' in node ? tagsIn(node.children) : [],
  );

/**
 * The places of the tags in some text. Tags with nothing between them are one place. A tag over a line
 * end has none, since the lines of a paragraph can be joined.
 *
 * @param body - The Markdown that the nodes stand in.
 * @param nodes - The nodes of the text.
 * @param styled - The places of the text in other character styles, which write the tags in them.
 */
export function tagPlaces(
  body: string,
  nodes: readonly Nodes[],
  styled: readonly BlockPlace[] = [],
): BlockPlace[] {
  const places: BlockPlace[] = [];
  for (const tag of tagsIn(nodes)) {
    const place = spanOf(tag);
    const last = places.at(-1);
    if (
      styled.some((each) => meets(each, place)) ||
      body.slice(place.start, place.end).includes('\n')
    ) {
      continue;
    }
    if (last?.end === place.start) {
      last.end = place.end;
    } else {
      places.push({ ...place });
    }
  }
  return places;
}
