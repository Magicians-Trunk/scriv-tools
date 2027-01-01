/**
 * Tables and lists of an item's text, read back where the compile does not convert them. Each
 * paragraph of a cell, and each list item, is then a line of plain text.
 */
import { EditError } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { ReadText } from './captions-back.ts';

/** The marker of a list item, as the compile writes it before the item: between two tabs. */
const MARKER = /^\t[^\t]*\t/;

/** Whether a paragraph holds words, a note or a picture, and so has a line in the compile. */
const holdsText = ({ text }: WrittenParagraph): boolean =>
  text.some((piece) => piece.note !== undefined || piece.text !== '');

/**
 * The paragraphs of plain lines, each in the cell or the list that the item holds it in. Nothing
 * in the text tells one cell from the next.
 *
 * @param text - The compiled text of a stretch.
 * @param shown - The stretch's paragraphs as the item holds them.
 * @param asRead - Reads the text of one line as paragraphs.
 * @returns The paragraphs.
 * @throws {@link EditError} When a line came or went, or lost its marker.
 */
export function readByLine(
  text: string,
  shown: readonly WrittenParagraph[],
  asRead: ReadText,
): WrittenParagraph[] {
  const lines = text.split('\n').filter((line) => line.trim() !== '');
  if (lines.length !== shown.filter(holdsText).length) {
    throw new EditError(
      'The compile writes each of these paragraphs as a line, so the place of a line that came or went cannot be told.',
    );
  }
  return shown.flatMap((held) => {
    if (!holdsText(held)) {
      return [held];
    }
    const line = lines.shift()!;
    if (held.list && !MARKER.test(line)) {
      throw new EditError('A list item lost the marker that the compile writes before it.');
    }
    const words = held.list ? line.replace(MARKER, '') : line;
    return asRead(words, [held]).map((read) => ({
      ...read,
      ...(held.cell ? { cell: held.cell } : {}),
      ...(held.list ? { list: held.list } : {}),
    }));
  });
}

/**
 * A read of compiled text whose tables and lists are plain lines.
 *
 * @param asRead - Reads compiled text as paragraphs.
 * @returns The read, which reads a table or a list that the item holds line by line.
 */
export const plainRead =
  (asRead: ReadText): ReadText =>
  (text, held) =>
    text.trim() !== '' && held.some(({ cell, list }) => cell !== undefined || list !== undefined)
      ? readByLine(text, held, asRead)
      : asRead(text, held);
