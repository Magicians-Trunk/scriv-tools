/** The tables of a finished compile whose dash rows take their width from the text. */
import type { Edit } from '../rtf/bound-edits.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { CellMark } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { isMeasured, measuredCells } from './markdown-style.ts';
import type { MarkdownStyle } from './markdown-style.ts';

/** The cells of each table, in order. */
function tablesOf(text: BoundText): CellMark[][] {
  const tables: CellMark[][] = [];
  for (const cell of text.marks.filter(ofKind('cell')).toSorted((a, b) => a.start - b.start)) {
    if (cell.opens) {
      tables.push([]);
    }
    tables.at(-1)!.push(cell);
  }
  return tables;
}

/** The changes of the spaces beside a cell's words, or of its dashes. The words keep their marks. */
function cellEdits({ start, end, row }: CellMark, was: string, now: string): Edit[] {
  if (was === now) {
    return [];
  }
  if (row === 'dashes') {
    return [{ start, end, text: now }];
  }
  const words = was.slice(1, -1);
  const before = now.length - now.trimStart().length;
  // A cell with no words has all its spaces after them.
  const lead = words === '' ? 1 : before;
  const after = now.length - lead - words.length;
  return [
    { start, end: start + 1, text: ' '.repeat(lead) },
    { start: end - 1, end, text: ' '.repeat(after) },
  ];
}

/**
 * A finished compile with each measured table as its style writes it: the dash row as wide as the
 * headings or the columns, and for columns each cell padded. The width goes by the final text, with
 * its links written and its placeholders filled in.
 */
export function measuredTables(text: BoundText, style: MarkdownStyle = {}): BoundText {
  if (!isMeasured(style)) {
    return text;
  }
  const edits = tablesOf(text).flatMap((cells) => {
    const texts = cells.map((cell) => ({ ...cell, text: text.text.slice(cell.start, cell.end) }));
    const now = measuredCells(style, texts);
    return texts.flatMap((cell, at) => cellEdits(cell, cell.text, now[at]!));
  });
  return text.edit(edits);
}
