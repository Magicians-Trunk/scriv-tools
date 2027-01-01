/** The shape that an edit gives a table, and why a table does not take one. */
import type { DocumentText } from '../document/document.ts';
import { same } from '../rtf/rich-text.ts';
import type { NewParagraph } from './edit-pieces.ts';
import { cutsNote } from './edit-places.ts';

/** A new paragraph of a table's cell: its text, and its paragraph style, header level and list. */
export type NewCellParagraph = Pick<NewParagraph, 'text' | 'style' | 'level' | 'list'>;

/** A paragraph of a table that an edit shapes: one the table holds, by its index, or a new one. */
export type TableParagraph = number | NewCellParagraph;

/** A table's shape: its rows, each of cells, each of paragraphs. */
export type TableShape = TableParagraph[][][];

/** A row of a table as it stands, for {@link tableRefusal}. */
export interface TableRowHeld {
  /** The paragraphs of each of its cells, by a number of their own. */
  cells: readonly (readonly number[])[];
  /** Whether one of its cells is merged with another. */
  isMerged: boolean;
  /** Whether one of its cells holds a table of its own. */
  holdsTable: boolean;
}

/** The first paragraph kept among these, when any is. */
export const keptIn = (paragraphs: TableParagraph[]) =>
  paragraphs.find((paragraph) => typeof paragraph === 'number');

/** Each row with as many cells as the widest, and each cell with a paragraph. */
export function evened(rows: TableShape): TableShape {
  const width = Math.max(...rows.map((row) => row.length));
  return rows.map((row) =>
    Array.from({ length: width }, (_, column) => {
      const cell = row[column] ?? [];
      return cell.length > 0 ? cell : [{ text: '' }];
    }),
  );
}

/** What to say of an edit of a table inside a table, or of the one around it. */
const NESTED =
  'A table inside a table keeps its rows and columns, and so does the table around it. Change the words in the cells instead.';

/** What to say of an edit that changes the rows or the columns of a table with merged cells. */
const MERGED_CELLS =
  'This table has merged cells, so its rows and columns cannot change. It takes a new row only at its end.';

/** What to say of an edit that changes a row with merged cells. */
const MERGED_ROW =
  'A row with merged cells cannot change. Change the words in its cells instead, or add a row at the end of the table.';

/** Whether a row keeps paragraphs of a row held, and has each in the cell that held it. */
const keepsRow = ({ cells }: TableRowHeld, row: TableShape[number]) =>
  keptIn(row.flat()) !== undefined &&
  row.every((cell, column) =>
    cell.every((each) => typeof each !== 'number' || cells[column]?.includes(each)),
  );

/**
 * Whether each row of a table is where it was, with the cells it had. New ones can follow, and a last
 * row that no merged cell reaches can go, as Undo takes out a row that came there.
 */
function keepsRows(held: readonly TableRowHeld[], rows: TableShape): boolean {
  const end = rows.findIndex((row) => keptIn(row.flat()) === undefined);
  const kept = rows.slice(0, end < 0 ? rows.length : end);
  return (
    rows[0]!.length === Math.max(...held.map(({ cells }) => cells.length)) &&
    keptIn(rows.slice(kept.length).flat(2)) === undefined &&
    kept.every((row, at) => held[at] !== undefined && keepsRow(held[at], row)) &&
    held.slice(kept.length).every(({ isMerged }) => !isMerged)
  );
}

/**
 * Why a table does not take a shape, or nothing where its cells let it. An edit stops on it,
 * and an editor can turn off the commands that make such a shape.
 *
 * @param held - The table's rows, as they stand.
 * @param shape - The table as it is to be. A number is the paragraph of `held` that it keeps.
 */
export function tableRefusal(held: readonly TableRowHeld[], shape: TableShape): string | undefined {
  if (held.some(({ holdsTable }) => holdsTable)) {
    return NESTED;
  }
  const merged = held.filter(({ isMerged }) => isMerged);
  if (merged.length === 0) {
    return undefined;
  }
  const rows = evened(shape);
  if (merged.some(({ cells }) => !rows.some((row) => same(row, cells)))) {
    return MERGED_ROW;
  }
  return keepsRows(held, rows) ? undefined : MERGED_CELLS;
}

/**
 * Whether an edit leaves each note that runs across paragraphs whole: where one goes on from one
 * paragraph to the next, the two still stand together. No table ends inside a note.
 */
export function keepsNotes(
  document: DocumentText,
  first: number,
  count: number,
  shape: TableShape,
) {
  const kept = shape.flat(2);
  if (cutsNote(document, first) && (count === 0 || kept[0] !== first)) {
    return false;
  }
  const held = Array.from({ length: count }, (_, at) => first + at);
  return held.every((at) => {
    if (!cutsNote(document, at + 1)) {
      return true;
    }
    const next = at + 1 < first + count ? at + 1 : undefined;
    const place = kept.indexOf(at);
    return next !== undefined && (place < 0 ? !kept.includes(next) : kept[place + 1] === next);
  });
}
