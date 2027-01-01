/** Where a paragraph is among a document's tables, and the places an edit cannot cut. */
import type { DocumentText } from '../document/document.ts';
import type { Paragraph } from './edit-markers.ts';
import { runsOn } from '../rtf/markup.ts';
import type { Alignment, Borders, TableCell, TableRow } from '../rtf/rich-text.ts';

/** Where a paragraph is in a document's tables: which table, row and cell, and which of the cell's. */
export interface TablePlace {
  /** Which of the document's tables, from 0. */
  table: number;
  /** Which row of the table, from 0. */
  row: number;
  /** Which cell of the row, from 0. */
  column: number;
  /** Which of the cell's paragraphs, from 0. */
  part: number;
}

/** Whether a paragraph is in a table, by its format, or because it ends a cell. */
export function inTable({ format, end }: Paragraph): boolean {
  return format.table?.inTable === true || (end.kind !== 'paragraph' && end.kind !== 'document');
}

/** Whether a paragraph is the first of a table's cell, or the first under a table. */
export function startsCell({ paragraphs }: Pick<DocumentText, 'paragraphs'>, at: number): boolean {
  const before = paragraphs[at - 1];
  return (
    before !== undefined &&
    (before.end.kind !== 'paragraph' || inTable(before) !== inTable(paragraphs[at]!))
  );
}

/** Whether a paragraph is in a table inside a table. */
export const isNested = ({ format }: Paragraph) => (format.table?.depth ?? 1) > 1;

/** Whether a paragraph ends a table. The last row of a table inside a cell ends no more than that one. */
const endsTable = ({ end }: Paragraph) => end.kind === 'row' && end.lastRow === true;

/** Whether a place falls inside a table, where nothing can go or end. */
export function cutsTable({ paragraphs }: DocumentText, at: number): boolean {
  const before = paragraphs[at - 1];
  const after = paragraphs[at];
  return !!before && !!after && inTable(before) && inTable(after) && !endsTable(before);
}

/** Whether a note runs across a place between paragraphs, where nothing can go or end. */
export function cutsNote({ paragraphs }: Pick<DocumentText, 'paragraphs'>, at: number): boolean {
  return paragraphs[at - 1]?.content.some(runsOn) === true;
}

/** What to say of an edit that would cut a note that runs across paragraphs. */
export const NOTE_ACROSS = 'An annotation that runs across paragraphs changes only as a whole.';

/** Where the first paragraph of the document's first table goes. */
const FIRST_PLACE: TablePlace = { table: 0, row: 0, column: 0, part: 0 };

/**
 * Where the paragraph after this one goes, should it be in a table, from where this one went or
 * would go. A paragraph outside a table ends a table of more than one row.
 */
export function placeAfter(place: TablePlace, paragraph: Paragraph): TablePlace {
  const nextTable = { table: place.table + 1, row: 0, column: 0, part: 0 };
  if (!inTable(paragraph)) {
    return place.row > 0 ? nextTable : place;
  }
  const { kind } = paragraph.end;
  if (endsTable(paragraph)) {
    return nextTable;
  }
  if (kind === 'row') {
    return { ...place, row: place.row + 1, column: 0, part: 0 };
  }
  if (kind === 'cell') {
    return { ...place, column: place.column + 1, part: 0 };
  }
  return { ...place, part: place.part + 1 };
}

/** Where each paragraph goes, should it be in a table, read in one pass through the document. */
export function tableStarts({ paragraphs }: DocumentText): TablePlace[] {
  let place = FIRST_PLACE;
  return paragraphs.map((paragraph) => {
    const here = place;
    place = placeAfter(place, paragraph);
    return here;
  });
}

/** Each paragraph's place in the document's tables. None for one outside them. */
export const tablePlaces = (document: DocumentText): (TablePlace | undefined)[] =>
  tableStarts(document).map((place, at) => (inTable(document.paragraphs[at]!) ? place : undefined));

/** A cell's layout, as a form may give it to change: how wide the cell is, and its borders. */
export interface CellLayout {
  /** How wide the cell is, in twips. */
  width: number;
  /** Its borders, by side, as its row's layout gives them. */
  borders: Borders;
  /** How it merges with the cells beside it, as read. Only a new table takes it. */
  merge?: TableCell['merge'];
  /** It holds a table of its own, as read. No edit changes it. */
  holdsTable?: true;
}

/** A table's cells' layouts as a form gives them, by row and cell. One given none stays. */
export type TableLayouts = (CellLayout | undefined)[][];

/**
 * How the lines of a table's paragraphs line up, by row, cell and paragraph. One given none stays,
 * and a new one takes that of the cell above it.
 */
export type TableAlignments = (Alignment | undefined)[][][];

/** What an edit gives a table besides its shape. */
export interface TableLooks {
  /** The cells' layouts, where any is to change. */
  layouts?: TableLayouts;
  /** How the lines of the cells' paragraphs line up, where any is to change. */
  alignments?: TableAlignments;
}

/** How wide a row's cell is, from its right edge and the one before it. */
export const cellWidth = ({ cells }: TableRow, at: number) =>
  cells[at]!.right - (cells[at - 1]?.right ?? 0);

/**
 * Each paragraph's cell layout, on the first paragraph of each cell. None for any other. A row's
 * layout is on its first paragraph.
 */
export function cellLayouts(document: DocumentText): (CellLayout | undefined)[] {
  const places = tablePlaces(document);
  const cellOf = (at: number) => {
    const place = places[at];
    return place && `${place.table} ${place.row} ${place.column}`;
  };
  const holding = new Set(
    document.paragraphs.flatMap((paragraph, at) => (isNested(paragraph) ? [cellOf(at)] : [])),
  );
  let row: TableRow | undefined;
  return places.map((place, at) => {
    const own = document.paragraphs[at]!.row;
    row = own && own.depth === 1 ? own : row;
    const cell = place?.part === 0 ? row?.cells[place.column] : undefined;
    return (
      cell && {
        width: cellWidth(row!, place!.column),
        borders: cell.borders,
        ...(cell.merge && { merge: cell.merge }),
        ...(holding.has(cellOf(at)) && { holdsTable: true as const }),
      }
    );
  });
}
