/** Where a table that the compile wrote ends in the compiled text, and the caption under its rows. */
import { TABLE_ROW } from './line-reads.ts';
import type { StylesBack } from './styles-back.ts';
import type { Piece } from './text-pieces.ts';

/** The end of the line that starts at a place in the text. */
function lineEnd(text: string, at: number): number {
  const end = text.indexOf('\n', at);
  return end < 0 ? text.length : end;
}

/** A caption that the compile writes under a table: its text, in brackets, on a line of its own. */
const CAPTION = /^\[(.*)\]$/;

/**
 * A table that starts at a place in the text: where its rows end, and the caption under them, in
 * the format's captions style, if the format has one and the table has one.
 */
export function tableAt(
  text: string,
  at: number,
  styles: Pick<StylesBack, 'caption'>,
): { rows: number; caption?: Piece } {
  let rows = lineEnd(text, at);
  while (text.startsWith(`\n${TABLE_ROW}`, rows)) {
    rows = lineEnd(text, rows + 1);
  }
  const end = lineEnd(text, rows + 1);
  const said = CAPTION.exec(text.slice(rows + 1, end));
  if (styles.caption === undefined || said === null) {
    return { rows };
  }
  const caption: Piece = {
    text: said[1]!,
    begun: true,
    style: styles.caption,
    start: rows + 1,
    end,
  };
  return { rows, caption };
}
