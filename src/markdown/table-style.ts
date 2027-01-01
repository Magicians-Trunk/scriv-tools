/** The rows of a Markdown table, as a Markdown style writes them. */
import type { Table, TableRow } from 'mdast';
import { columnWidths, dashCell, isMeasured, measuredCells } from '../document/markdown-style.ts';
import type { CellText, ColumnWidths, MarkdownStyle } from '../document/markdown-style.ts';
import { startsWithHeading } from './one-row-tables.ts';

/** A row, as the compile writes it. */
const rowOf = (cells: readonly string[]) => `|${cells.map((cell) => `${cell}|`).join('')}`;

/** The words of each cell of a row, as the text has them. */
const wordsIn = (body: string, { children }: TableRow): string[] =>
  children.map(({ children: held }) =>
    held.length === 0
      ? ''
      : body.slice(held[0]!.position!.start.offset, held.at(-1)!.position!.end.offset),
  );

/** A table's words, with what a style needs to write them. */
export interface TableWords {
  /** The cells of each row. The compile takes the white space at the start of each away. */
  rows: CellText[][];
  /** The rows with a cell that starts with white space that Markdown reads as its text. */
  spaced: number[];
  /** The side of each column. */
  sides: CellText['alignment'][];
  /** The place of the dash row among the lines. */
  dashes: number;
  columns: ColumnWidths;
}

/** The words of a table, from the text of its file. */
export function tableWords(body: string, table: Table): TableWords {
  const sides = table.children[0]!.children.map((_, at) => table.align?.[at] ?? 'left');
  const words = table.children.map((row) => wordsIn(body, row));
  const rows = words.map((row, at) =>
    row.map((text, column): CellText => ({
      row: at,
      column,
      alignment: sides[column]!,
      text: ` ${text.trimStart()} `,
    })),
  );
  return {
    rows,
    spaced: words.flatMap((row, at) => (row.some((text) => text !== text.trimStart()) ? [at] : [])),
    sides,
    dashes: startsWithHeading(table) ? 1 : 0,
    columns: columnWidths(rows.flat()),
  };
}

/** The dash row of a table as a style writes it. A count of dashes takes no width from the text. */
export const dashLine = ({ sides, columns }: TableWords, style: MarkdownStyle): string =>
  rowOf(
    sides.map((alignment, column) => {
      const widths = style.tableDashes === 'columns' ? columns.widths : columns.headings;
      return dashCell(style, alignment, isMeasured(style) ? widths.get(column) : undefined);
    }),
  );

/** Each line of a table as a style writes it. */
export function tableLines(words: TableWords, style: MarkdownStyle): string[] {
  const { rows, dashes, columns } = words;
  const lines = rows.map((row) =>
    rowOf(isMeasured(style) ? measuredCells(style, row, columns) : row.map(({ text }) => text)),
  );
  return lines.toSpliced(dashes, 0, dashLine(words, style));
}
