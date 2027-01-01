/** The inline nodes of a paragraph, with the text in styles that keep it as typed as the file has it. */
import type { Nodes, PhrasingContent } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { markdownTree } from './markdown-tree.ts';
import { ESCAPED, REFERENCE } from './meaning-kept.ts';
import { linesEvened } from './styled-text.ts';
import { isAsTyped, isCrossed, piecesOf, spanOf } from './typed-places.ts';

/** A node's plain text. */
export const plainText = (node: Nodes): string =>
  ('value' in node ? node.value : '') +
  ('children' in node ? node.children.map(plainText).join('') : '');

/** An escaped character or a character reference. */
const ESCAPE_OR_REFERENCE = new RegExp(`${ESCAPED.source}|${REFERENCE.source}`, 'gi');

/** Text as Markdown reads it, where no mark in it means anything. */
const readText = (markdown: string): string =>
  linesEvened(markdown).replaceAll(
    ESCAPE_OR_REFERENCE,
    (found, escaped: string | undefined) => escaped ?? plainText(markdownTree(found)),
  );

/** A part of a node's Markdown as text: as the file has it, or as Markdown reads it. */
const textNode = (
  node: PhrasingContent,
  { start, end }: BlockPlace,
  value: string,
): PhrasingContent => ({
  type: 'text',
  value,
  position: {
    start: { ...node.position!.start, offset: start },
    end: { ...node.position!.end, offset: end },
  },
});

/**
 * Inline nodes with each one in text as typed as the text that its Markdown is. A node with an edge
 * in such text is text too, since its marks then mean nothing.
 *
 * @param nodes - The nodes.
 * @param body - The Markdown that they stand in.
 * @param places - The places of the text as typed in it.
 */
export function withTypedText(
  nodes: readonly PhrasingContent[],
  body: string,
  places: readonly BlockPlace[],
): PhrasingContent[] {
  if (places.length === 0) {
    return [...nodes];
  }
  return nodes.flatMap((node): PhrasingContent[] => {
    if (node.type === 'text' || isAsTyped(node, places) || isCrossed(node, places)) {
      const pieces = piecesOf(spanOf(node), places);
      return pieces.length === 1 && !pieces[0]!.isTyped
        ? [node]
        : pieces.map((piece) => {
            const source = body.slice(piece.start, piece.end);
            return textNode(node, piece, piece.isTyped ? source : readText(source));
          });
    }
    return 'children' in node
      ? [{ ...node, children: withTypedText(node.children, body, places) }]
      : [node];
  });
}
