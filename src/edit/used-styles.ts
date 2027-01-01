/**
 * A document's list of style IDs, kept to the styles its text uses. An edit that takes the last
 * use of a style out of a document leaves its ID in the list, and the list then names a style
 * that the document does not use.
 */
import type { DocumentText } from '../document/document.ts';
import { styleMarker } from './edit-markers.ts';
import type { MarkupNode } from '../rtf/markup.ts';

/** The indexes into its document's style IDs that the style markers of `nodes` name. */
function indexesUsed(nodes: MarkupNode[], used: Set<number>): Set<number> {
  for (const node of nodes) {
    if (node.kind === 'style') {
      used.add(node.index);
    } else if ('content' in node) {
      indexesUsed(node.content, used);
    }
  }
  return used;
}

/** The indexes into its style IDs that a document's text uses. */
const indexesIn = ({ paragraphs }: DocumentText): Set<number> =>
  indexesUsed(
    paragraphs.flatMap(({ content }) => content),
    new Set(),
  );

/** The IDs of the styles that a document's text uses. */
export const usedStyleIds = (document: DocumentText): string[] =>
  [...indexesIn(document)].flatMap((index) => document.styleIds[index] ?? []);

/** Markup with each style marker numbered by `moved`, from its old index to its new one. */
function renumbered(nodes: MarkupNode[], moved: Map<number, number>): MarkupNode[] {
  return nodes.map((node) => {
    if (node.kind === 'style') {
      const index = moved.get(node.index)!;
      return { ...node, ...styleMarker(node.scope, index, node.closing, node.format) };
    }
    return 'content' in node ? { ...node, content: renumbered(node.content, moved) } : node;
  });
}

/**
 * A document whose style IDs list only the styles its text uses, in the order it listed them, with
 * its style markers numbered to match. A document that uses every style it lists comes back as
 * it is, as does one with a marker past the end of its list.
 *
 * @param document - The document, which stays as it is.
 * @returns The document, or a copy with the styles it does not use left out.
 */
export function withUsedStyles(document: DocumentText): DocumentText {
  const used = indexesIn(document);
  const { length } = document.styleIds;
  // A marker that names no listed style keeps its number, so the list keeps every place it had.
  if (used.size === length || [...used].some((index) => index >= length)) {
    return document;
  }
  const kept = document.styleIds.flatMap((id, index) => (used.has(index) ? [{ id, index }] : []));
  const moved = new Map(kept.map(({ index }, now) => [index, now]));
  return {
    ...document,
    styleIds: kept.map(({ id }) => id),
    paragraphs: document.paragraphs.map((paragraph) => ({
      ...paragraph,
      content: renumbered(paragraph.content, moved),
    })),
  };
}

/**
 * A document whose style markers number the styles of another list of style IDs, such as the
 * `.styles` file that a merge keeps from one side.
 *
 * @param document - The document, which stays as it is.
 * @param styleIds - The list its markers are to number.
 * @returns A copy that lists `styleIds`, with each marker numbered to name the style it named, or
 *   nothing when a style the text uses is not in the list.
 */
export function withStyleList(
  document: DocumentText,
  styleIds: readonly string[],
): DocumentText | undefined {
  const used = indexesIn(document);
  const moved = new Map<number, number>();
  for (const index of used) {
    const now = styleIds.indexOf(document.styleIds[index]!);
    if (now === -1) {
      return undefined;
    }
    moved.set(index, now);
  }
  return {
    ...document,
    styleIds: [...styleIds],
    paragraphs: document.paragraphs.map((paragraph) => ({
      ...paragraph,
      content: renumbered(paragraph.content, moved),
    })),
  };
}
