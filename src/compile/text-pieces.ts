/** The pieces of a compiled text that come back in ways of their own, such as the code of an MDX file. */
import type { Nodes, RootContent } from 'mdast';
import { isAlertText } from '../markdown/alert-line.ts';
import { isHtmlComment } from '../markdown/mdx-blocks.ts';
import type { TextBlock } from '../markdown/markdown-tree.ts';
import { blocksIn } from './block-places.ts';
import type { StylesBack } from './styles-back.ts';

/** A piece of the text, and the paragraph style of its run, if any. */
export interface Piece {
  text: string;
  /** Where the piece starts in the text it came from. */
  start: number;
  /** Where the piece ends in the text it came from. */
  end: number;
  /** The style of the run of paragraphs that the piece is. */
  style?: string;
  /** The styles that start the run alike and end it, each of which makes it. */
  alike?: string[];
  /** Its text keeps what the style writes, which Markdown reads itself. */
  kept?: true;
  /** Its text goes on in a line, after the text that its style writes there. */
  begun?: true;
  /** It is code, whose text holds no runs in a character style. */
  code?: true;
  /** The paragraphs of a block that comes back as raw markup, or why it can't come back. */
  raw?: TextBlock[] | string;
  /** It is code in a form that Markdown does not read, each of its lines a line of code. */
  lines?: true;
}

/** The line breaks after a block, and the spaces on them. */
const BREAKS = /(?:[ \t]*\n)*/y;

/** Whether a tag goes over the end of a line in a node, where a paragraph would lose the spaces. */
const holdsLongTag = (node: Nodes): boolean =>
  node.type === 'html'
    ? node.value.includes('\n') && !isHtmlComment(node.value)
    : 'children' in node && node.children.some(holdsLongTag);

/** What a block comes back as where it is raw markup, or none where the styles read it. */
function rawOf(
  node: RootContent,
  text: string,
  isParted: boolean,
  { mdxCode, rawAlert }: Pick<StylesBack, 'mdxCode' | 'rawAlert'>,
): TextBlock[] | string | undefined {
  if (node.type === 'html') {
    return isHtmlComment(node.value) ? undefined : mdxCode?.(text, isParted);
  }
  if (node.type === 'paragraph' && mdxCode !== undefined && holdsLongTag(node)) {
    return mdxCode(text, isParted);
  }
  return isAlertText(text) ? rawAlert?.(text, isParted) : undefined;
}

/**
 * Each block of a text that comes back as raw markup, with the line breaks after it, by where its first
 * line starts: the code and the elements of an MDX file, and an alert that no style writes. A comment in
 * HTML is none, since it can be a comment of the project.
 */
export function rawPieces(
  text: string,
  styles: Pick<StylesBack, 'mdxCode' | 'rawAlert'>,
): Map<number, Piece> {
  const pieces = new Map<number, Piece>();
  if (styles.mdxCode === undefined && styles.rawAlert === undefined) {
    return pieces;
  }
  for (const node of blocksIn(text, 0, text.length, styles.mdxCode !== undefined)) {
    const [start, to] = [node.position!.start.offset!, node.position!.end.offset!];
    BREAKS.lastIndex = to;
    const end = to + BREAKS.exec(text)![0].length;
    const raw = rawOf(node, text.slice(start, to), end < text.length, styles);
    if (raw !== undefined) {
      pieces.set(start, { text: text.slice(start, end), start, end, raw });
    }
  }
  return pieces;
}
