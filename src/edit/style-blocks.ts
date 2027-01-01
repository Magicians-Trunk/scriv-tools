/**
 * The blocks of a paragraph style: paragraphs side by side that the style's markers hold as one. A
 * style's prefix and suffix go around a whole block, so the compile writes two code blocks where the
 * markers close the style and open it again between two lines.
 */
import type { DocumentText } from '../document/document.ts';
import {
  emptyStyleEnd,
  leadingMarkers,
  openAtText,
  opensAt,
  openWhere,
  styleMarker,
} from './edit-markers.ts';
import type { OpenAt, Paragraph, Paragraphs } from './edit-markers.ts';
import { firstText } from './edit-pieces.ts';
import type { MarkupNode, StyleMarker } from '../rtf/markup.ts';

/** How a paragraph stands to the one before it in the same style: in one block, or in two. */
export type BlockEdge = 'joined' | 'apart';

/** Whether a node opens or closes a paragraph style. */
const isParagraphStyle = (node: MarkupNode | undefined): node is StyleMarker =>
  node?.kind === 'style' && node.scope === 'paragraph';

/** Where a paragraph's leading markers open a paragraph style, or -1. */
const openingIn = (paragraph: Paragraph) =>
  paragraph.content
    .slice(0, leadingMarkers(paragraph))
    .findIndex((node) => isParagraphStyle(node) && !node.closing);

/**
 * How paragraph `at` stands to the one before it. None where the two are not in one paragraph style.
 * Given `opens`, it takes what is open where a paragraph starts from that.
 */
export function blockEdge(document: Paragraphs, at: number, opens?: OpenAt): BlockEdge | undefined {
  const paragraph = document.paragraphs[at];
  if (at === 0 || !paragraph) {
    return undefined;
  }
  const style = (index: number) =>
    openAtText(document, index, openWhere(document, index, opens)).paragraph;
  const own = style(at);
  if (own === undefined || own !== style(at - 1)) {
    return undefined;
  }
  return openingIn(paragraph) < 0 ? 'joined' : 'apart';
}

/** How each paragraph stands to the one before it, read in one pass through the document. */
export function blockEdges(document: Paragraphs): (BlockEdge | undefined)[] {
  const opens = opensAt(document);
  return document.paragraphs.map((_, at) => blockEdge(document, at, (place) => opens[place]!));
}

/**
 * Takes the markers between a paragraph and the one before it out, so that the two are one block. The
 * marker that ends the style in a paragraph with no text goes on to the start of the next one, as the
 * paragraph would not be in the style with its end alone. Where the next can't start with it, as it is
 * a list item or there is none, the two stay apart. The end stays in a list item.
 */
function joinBlocks(before: Paragraph, paragraph: Paragraph, next: Paragraph | undefined): void {
  const end = emptyStyleEnd(paragraph);
  if (end < paragraph.content.length && !paragraph.marker) {
    if (!next || next.marker) {
      return;
    }
    next.content.unshift(...paragraph.content.splice(end).filter(isParagraphStyle));
  }
  const last = before.content.at(-1);
  if (isParagraphStyle(last) && last.closing) {
    before.content.pop();
  }
  const opening = openingIn(paragraph);
  paragraph.content = paragraph.content.filter(
    (node, place) => place > opening || !isParagraphStyle(node),
  );
}

/**
 * Closes the style `index` after a paragraph and opens it again in the next one. A list item starts
 * with its marker, so the style closes before the mark of the paragraph before it.
 */
function partBlocks(before: Paragraph, paragraph: Paragraph, index: number): void {
  const format = firstText(paragraph.content)?.format ?? paragraph.end.format;
  const opening = styleMarker('paragraph', index, false, format);
  const place = paragraph.content.findIndex((node) => node.kind !== 'tag');
  const at = place < 0 ? paragraph.content.length : place;
  if (paragraph.marker) {
    before.content.push(styleMarker('paragraph', index, true, before.end.format));
    paragraph.content.splice(at, 0, opening);
  } else {
    const closing = styleMarker('paragraph', index, true, format);
    paragraph.content.splice(at, 0, closing, opening);
  }
}

/**
 * Makes paragraph `at` stand to the one before it as `edge` says. Two that are not in one paragraph
 * style stay as they are.
 */
export function setBlockEdge(
  document: DocumentText,
  at: number,
  edge: BlockEdge,
  opens?: OpenAt,
): void {
  const now = blockEdge(document, at, opens);
  if (now === undefined || now === edge) {
    return;
  }
  const before = document.paragraphs[at - 1]!;
  const paragraph = document.paragraphs[at]!;
  if (edge === 'joined') {
    joinBlocks(before, paragraph, document.paragraphs[at + 1]);
  } else {
    const { paragraph: index } = openWhere(document, at, opens);
    partBlocks(before, paragraph, index!);
  }
}
