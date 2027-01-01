/**
 * Remove trailing whitespace from documents, run back: the spaces that the compile cut off the end
 * of a document's last line go back to the end of the text.
 */
import type { Inline } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { TextOptions } from '../document/document-text.ts';
import type { ReadSides } from './lossy-layout.ts';
import { empty } from './paragraph-joins.ts';

/** The spaces that the compile cut off a document's last line. */
export interface CutSpaces {
  /** The line's place in the document's paragraphs. */
  line: number;
  /** The spaces, as the line holds them. */
  spaces: Inline[];
}

/**
 * The spaces that the compile cut off a document's last line, or none where it cut none. The spaces
 * of a link's text and of a note stay in the compile.
 *
 * @param paragraphs - The document's paragraphs.
 * @param options - The compile's options, whose Remove trailing whitespace from documents cuts them.
 */
export function cutSpaces(
  paragraphs: readonly WrittenParagraph[],
  { removeTrailingWhitespace }: TextOptions,
): CutSpaces | undefined {
  const line = paragraphs.findLastIndex((paragraph) => !empty(paragraph));
  const last = paragraphs[line];
  if (!removeTrailingWhitespace || !last || last.cell) {
    return undefined;
  }
  const spaces: Inline[] = [];
  for (const piece of last.text.toReversed()) {
    const kept = piece.note || piece.link ? piece.text : piece.text.trimEnd();
    if (kept !== piece.text) {
      spaces.unshift({ ...piece, text: piece.text.slice(kept.length) });
    }
    if (kept !== '') {
      break;
    }
  }
  return spaces.length === 0 ? undefined : { line, spaces };
}

/** Paragraphs with the spaces at the end of the last one with words. */
function ending(paragraphs: readonly WrittenParagraph[], spaces: Inline[]): WrittenParagraph[] {
  const line = paragraphs.findLastIndex((paragraph) => !empty(paragraph));
  return paragraphs.map((paragraph, at) =>
    at === line ? { ...paragraph, text: [...paragraph.text, ...spaces] } : paragraph,
  );
}

/**
 * Both reads of a stretch of a document, with the spaces that the compile cut off its last line at
 * the end of each, where the stretch holds that line.
 */
export const withCutSpaces = <Sides extends ReadSides>(
  sides: Sides,
  { first, last }: { first: number; last: number },
  cut: CutSpaces | undefined,
): Sides =>
  cut && first <= cut.line && cut.line < last
    ? { ...sides, was: ending(sides.was, cut.spaces), now: ending(sides.now, cut.spaces) }
    : sides;
