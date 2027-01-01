/**
 * What the lines of a document ask for that the compile goes on without: a table that it leaves
 * as typed, a styled empty line, and a block of Markdown that it splits.
 */
import type { Line, TextInput } from './document-text.ts';
import { paragraphsApart } from './separate-blocks.ts';
import { splitBlocks } from './typed-blocks.ts';
import type { ResolvedCell } from './resolve-markup.ts';
import { hasCellBar } from './unwritten-text.ts';

/** Takes what a table asks for that the compile goes on without. */
export function tableLeftOut(
  rows: readonly ResolvedCell[][],
  { leftOut, settings }: TextInput,
): void {
  // Escape special characters writes the mark with a backslash.
  const escapes = settings.text.richText?.escape === true;
  if (!escapes && rows.flat().some((cell) => hasCellBar(cell.paragraphs))) {
    leftOut?.add('text-to-markdown/cell-bar');
  }
}

/** Takes what the lines of a document ask for that the compile goes on without. */
export function documentLeftOut(lines: readonly Line[], input: TextInput): void {
  const { leftOut, settings } = input;
  // Escaped marks make no block of Markdown.
  if (settings.text.richText?.escape === false) {
    const isApart = (at: number) =>
      lines[at - 1]!.typed !== '' &&
      lines[at]!.typed !== '' &&
      paragraphsApart(lines[at - 1]!, lines[at]!, input);
    for (const block of splitBlocks(
      lines.map(({ typed }) => typed),
      isApart,
    )) {
      leftOut?.add('text-to-markdown/split-markup', block);
    }
  }
}
