/** The marks alone on a line of a quote that the compile does not write. */
import type { RootContent } from 'mdast';
import type { FileReading, FoundConstruct } from './classify-constructs.ts';
import { endStyle } from './found-styles.ts';
import { placeOf } from './inline-constructs.ts';
import { isAlert } from './meaning-kept.ts';
import { spacesStyle } from './style-runs.ts';

/** A quote mark alone on a line that the compile does not write. */
interface LostMark {
  /** The paragraph before it. */
  after: FoundConstruct;
  /** The paragraph's style. */
  style: string;
  /** The line of the mark in the file's Markdown, from 1. */
  line: number;
}

/**
 * Each quote mark alone on a line that the compile does not write. For the style that means a quote,
 * the compile writes that line between two paragraphs, where it turns space or rich text into
 * Markdown. For any other style it writes none.
 *
 * @param read - The file's Markdown.
 * @param node - The quote. Any other block loses no such mark.
 * @param words - The paragraphs of the quote, in their styles.
 */
export function lostMarks(
  read: FileReading,
  node: RootContent,
  words: readonly FoundConstruct[],
): LostMark[] {
  if (node.type !== 'blockquote') {
    return [];
  }
  const { model, roles, writing } = read.reading;
  const keeps = (style: string) =>
    spacesStyle(model.format, style) ||
    (style === roles.quote && (writing.spaces || writing.scripts));
  return node.children.flatMap((child, at): LostMark[] => {
    const { start, end } = placeOf(child, read.from);
    const after = words.find(
      ({ construct: { place } }) => place.start === start && place.end === end,
    );
    const style = endStyle(after);
    const next = node.children[at + 1]?.position!.start.line ?? node.position!.end.line + 1;
    const line = child.position!.end.line + 1;
    return after !== undefined && style !== undefined && line < next && !keeps(style)
      ? [{ after, style, line }]
      : [];
  });
}

/** Whether a block is an alert that lacks such a mark, which GitHub reads as two blocks. */
export const cutsAlert = (
  { body }: FileReading,
  node: RootContent,
  marks: readonly LostMark[],
): boolean => marks.length > 0 && isAlert(node, body);

/** Says of each such mark in the review that the compile does not write it. */
export function namesLostMarks(read: FileReading, marks: readonly LostMark[]): void {
  for (const { after, style, line } of marks) {
    after.otherwise ??= `Line ${line + read.linesBefore} is a quote mark alone after text in the style ${style}. The compile does not write that mark.`;
  }
}
