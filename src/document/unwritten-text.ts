/**
 * What the lines of a document hold as typed: the caption of an image, the start of a heading, and
 * a `|` in a table cell, which the compile writes as it is.
 */
import type { ResolvedNode } from './resolve-markup.ts';

/** What a line of a document holds, before the compile writes it. */
export interface TypedLine {
  /** Its typed text, with none of what the compile writes. */
  typed: string;
  /** Whether it holds an image. */
  image: boolean;
  /** The paragraph style that it starts in. */
  style?: string | undefined;
}

/** A caption on the same line as its image, after a space: `"Caption"` or `[Caption]`. */
const CAPTION_BESIDE =
  /^(?<before>\s+(?:"(?=[^"]+"\s*$)|\[(?=[^\]]+\]\s*$)))[^]*?(?<after>["\]]\s*)$/;

/** A caption on a line of its own: `[Caption]`, and not a footnote's `[^1]`. */
const CAPTION_LINE = /^(?<before>\s*\[)(?=[^\]^][^\]]*\]\s*$)[^]*?(?<after>\]\s*)$/;

/** What stands around the words of a caption in a line's typed text. */
export interface CaptionEdges {
  /** Where the caption can stand: beside its image, or on a line of its own. None for no caption. */
  kind?: 'beside' | 'line';
  /** How many characters stand before the words. */
  before: number;
  /** How many characters stand after them. */
  after: number;
}

/** The edges of a caption in quotes or brackets, by a line's typed text. */
export function captionEdges(typed: string): CaptionEdges {
  const beside = CAPTION_BESIDE.exec(typed);
  const { before = '', after = '' } = (beside ?? CAPTION_LINE.exec(typed))?.groups ?? {};
  const kind = beside ? 'beside' : 'line';
  return { ...(before === '' ? {} : { kind }), before: before.length, after: after.length };
}

/** A `|` with no backslash before it. */
const CELL_BAR = /(?<!\\)\|/;

/** Whether a line of Markdown starts a heading. */
export const startsHeading = (line: string): boolean => /^ {0,3}#/.test(line);

/** The typed text of nodes, included documents' too, with none of what the compile writes. */
export const typedText = (nodes: readonly ResolvedNode[]): string => nodes.map(typedOf).join('');

/** The typed text of a node. */
function typedOf(node: ResolvedNode): string {
  if (node.kind === 'text') {
    return node.written ? '' : node.text;
  }
  return node.kind === 'included' ? typedText(node.content) : '';
}

/** What a paragraph holds, before the compile writes it. */
export const typedLine = (nodes: readonly ResolvedNode[]): TypedLine => ({
  typed: typedText(nodes),
  image: nodes.some((node) => node.kind === 'text' && node.image !== undefined),
});

/** Whether a table cell holds a `|`, which Markdown reads as the end of the cell. */
export const hasCellBar = (paragraphs: readonly ResolvedNode[][]): boolean =>
  paragraphs.some((nodes) => CELL_BAR.test(typedText(nodes)));
