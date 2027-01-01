/**
 * The inline nodes of a paragraph's or heading's own text, read again without the text that its style
 * writes around it.
 */
import type { PhrasingContent, RootContent } from 'mdast';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { MarkdownError, markdownTree } from './markdown-tree.ts';
import { withoutLook } from './style-looks.ts';
import { spanOf } from './typed-places.ts';

/**
 * The inline nodes of the first paragraph or heading among nodes that starts in a span, if any.
 * The span ends before `end`.
 */
function phrasingIn(
  nodes: readonly RootContent[],
  from: number,
  end: number,
): PhrasingContent[] | undefined {
  for (const node of nodes) {
    const { start } = spanOf(node);
    if ((node.type === 'paragraph' || node.type === 'heading') && start >= from && start < end) {
      return node.children;
    }
    const inner = 'children' in node ? phrasingIn(node.children, from, end) : undefined;
    if (inner !== undefined) {
      return inner;
    }
  }
  return undefined;
}

/**
 * Stands before text that the parser reads again, so that the text starts no block of its own, as
 * `1. ` or `---` would. It is punctuation with no meaning in Markdown, so bold and italic marks
 * after it read as they do at the start of a line.
 */
const GUARD = '\u2016';

/** The part of the body that the parser reads again: the top-level block that holds a paragraph. */
export interface ReadAgain {
  /** Where the first line of the block starts in the body. */
  start: number;
  /** Where the block ends in the body. */
  end: number;
  /** The number of the block's first line. */
  line: number;
  /** The definitions of the body, which a link or a footnote in the text can name. */
  definitions: string;
}

/**
 * A paragraph's or heading's inline nodes in the place of its own text in the body, read again by
 * the parser with the text before and after it taken out, so that each cut falls at the parser's
 * own edge: an escape or a character reference before it reads as one character. The spaces after
 * the cut go too, since Markdown reads none at the start of a paragraph. The rest of the block and
 * the definitions stay, so that the notes and the container around the text read as before. The marks of the
 * style's own bold or italics stand around the text again, so that it reads as the compile wrote
 * it, and then that look goes. Where nothing is left on the first line, the text starts on the next
 * line of the node. None where nothing of the node is left.
 *
 * @param fileBody - The body.
 * @param node - The paragraph or heading.
 * @param own - The place of its own text in the body.
 * @param marker - The marks of its style's bold or italics.
 * @param block - The part of the body to read again.
 * @throws MarkdownError Where the parser finds no such text again.
 */
export function phrasingFrom(
  fileBody: string,
  node: Extract<RootContent, { type: 'paragraph' | 'heading' }>,
  own: BlockPlace,
  marker: string,
  block: ReadAgain,
): PhrasingContent[] {
  const { start, end } = spanOf(node);
  const text = fileBody.slice(own.start, own.end).replace(/^\s+/, '');
  if (text === '') {
    return [];
  }
  // A heading without its hashes would run on from the text before it, and into the text after it.
  const before = node.type === 'heading' ? '\n\n' : '';
  const after = node.type === 'heading' ? '\n\n' : '';
  const defined = text.includes('[') ? `\n\n${block.definitions}` : '';
  const rest = `${after}${fileBody.slice(end, block.end)}${defined}`;
  const body = `${fileBody.slice(block.start, start)}${before}${GUARD}${marker}${text}${marker}${rest}`;
  const from = start - block.start + before.length;
  const found = phrasingIn(markdownTree(body).children, from, from + GUARD.length);
  const [first, ...others] = found ?? [];
  if (first?.type !== 'text') {
    throw new MarkdownError(`The text of "${fileBody.slice(start, end)}" does not read alone.`);
  }
  const moved = own.end - text.length - from - GUARD.length - marker.length;
  const value = first.value.slice(GUARD.length);
  const opens = { ...first.position!.start, offset: first.position!.start.offset! + GUARD.length };
  const opening =
    value === '' ? [] : [{ ...first, value, position: { ...first.position!, start: opens } }];
  const cut = withoutLook({ type: 'paragraph', children: [...opening, ...others] }, marker);
  return cut.children.map((each) => placedBy(each, moved, block.line - 1));
}

/**
 * A node read again with text cut out before it, with its place and each of its children's put
 * back where they stand in the body, so that a run in a character style finds its text.
 */
function placedBy<T extends PhrasingContent>(node: T, by: number, lines: number): T {
  const { start, end } = node.position!;
  const position = {
    start: { ...start, line: start.line + lines, offset: start.offset! + by },
    end: { ...end, line: end.line + lines, offset: end.offset! + by },
  };
  const children =
    'children' in node
      ? { children: node.children.map((child) => placedBy(child, by, lines)) }
      : {};
  return { ...node, position, ...children };
}
