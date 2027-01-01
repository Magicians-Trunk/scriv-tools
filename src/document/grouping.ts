/** A document's paragraphs grouped as the compile reads them: table rows and list items. */
import type { Alignment, ListLevel, RichDocument, TableRow } from '../rtf/rich-text.ts';

/** Where a paragraph sits in a list: its level, its marker, and how its level numbers. */
export interface RtfListItem {
  /** The nesting level, from 0. */
  level: number;
  /** The marker as drawn, such as `•` or `2.`. */
  marker: string;
  /** The level's number format from the list table (`\levelnfc`: 0 decimal, 23 bullet…). */
  format?: number;
  /** A level in a bullet's format whose text still writes a number, which Scrivener numbers. */
  counted?: true;
  /** The number that its level starts at, where that is not 1. */
  startAt?: number;
  /** The list that it is in, by its override (`\ls`). */
  override?: number;
}

/** The list table's bullet format (`\levelnfc23`). */
const BULLET_FORMAT = 23;

/** Whether a list level's text writes a number, whatever its format says. */
export function writesNumber({ text }: ListLevel): boolean {
  return text.parts.some((part) => typeof part !== 'string');
}

/** A paragraph as the compile reads it: its content or a table row's cells, and its list place. */
export interface Grouped<T> {
  content: T;
  /** Which of the document's paragraphs it is, when it is one of them and in no table. */
  index?: number;
  list?: RtfListItem;
  row?: GroupedCell<T>[];
  /** Whether the row is the last of its table: a table can come right after another. */
  isLastRow?: true;
}

/** A table cell as the compile reads it: its paragraphs, alignment and merge. */
export interface GroupedCell<T> {
  paragraphs: T[];
  /** Which of the document's paragraphs each is. None for one another document included. */
  indices: number[];
  alignment: Alignment;
  /**
   * `first` starts cells merged across columns, and `rest` continues them. `top` starts cells
   * merged down rows, and `below` continues them.
   */
  merge: 'none' | 'first' | 'rest' | 'top' | 'below';
}

/**
 * A document's paragraphs grouped as the compile reads them: a table's paragraphs into rows of
 * cells, and list items with their marker, level and number format. A document that ends in a
 * paragraph mark has an empty last line. That is not so after a table, where Cocoa always writes
 * a mark that is not part of the text.
 *
 * A cell of a table inside a cell is a paragraph of the outer cell, as Scrivener 3.5.2 compiles it.
 * The mark that ends the outer cell after that table is no paragraph.
 */
export function groupParagraphs<T extends { length: number }>(
  document: Pick<RichDocument<T>, 'lists' | 'listOverrides' | 'paragraphs'>,
  empty: T,
): Grouped<T>[] {
  const paragraphs: Grouped<T>[] = [];
  // Each list item's number formats, by the override (`\ls`) it names.
  const lists = new Map(document.lists.map((list) => [list.id, list.levels]));
  const levelsOf = new Map(
    document.listOverrides.map(({ override, listId }) => [override, lists.get(listId)]),
  );
  let row: TableRow | undefined;
  let cells: GroupedCell<T>[] = [];
  let cellParagraphs: T[] = [];
  let cellIndices: number[] = [];
  let endsNested = false;
  for (const [index, paragraph] of document.paragraphs.entries()) {
    row = paragraph.row ?? row;
    const { content } = paragraph;
    const { table } = paragraph.format;
    const { kind, lastRow } = paragraph.end;
    if (kind === 'nestcell' || kind === 'nestrow') {
      cellParagraphs.push(content);
      cellIndices.push(index);
      endsNested = kind === 'nestrow';
      continue;
    }
    if (kind !== 'paragraph' && kind !== 'document') {
      const isMark = endsNested && content.length === 0;
      const cell: GroupedCell<T> = {
        paragraphs: isMark ? cellParagraphs : [...cellParagraphs, content],
        indices: isMark ? cellIndices : [...cellIndices, index],
        alignment: paragraph.format.alignment ?? 'left',
        merge: row?.cells[cells.length]?.merge ?? 'none',
      };
      cells.push(cell);
      cellParagraphs = [];
      cellIndices = [];
      endsNested = false;
      if (kind === 'row') {
        paragraphs.push({ content: empty, row: cells, ...(lastRow ? { isLastRow: true } : {}) });
        cells = [];
      }
      continue;
    }
    if (table?.inTable || cells.length > 0 || cellParagraphs.length > 0) {
      cellParagraphs.push(content);
      cellIndices.push(index);
      continue;
    }
    const read: Grouped<T> = { content, index };
    if (paragraph.marker) {
      const level = paragraph.format.list?.level ?? 0;
      const marker = paragraph.marker
        .map((run) => run.text)
        .join('')
        .trim();
      const item: RtfListItem = { level, marker };
      const override = paragraph.format.list?.override;
      const format = override === undefined ? undefined : levelsOf.get(override)?.[level];
      if (format) {
        item.format = format.numberFormat;
        item.override = override!;
      }
      if (format?.startAt !== undefined && format.startAt !== 1) {
        item.startAt = format.startAt;
      }
      if (format?.numberFormat === BULLET_FORMAT && writesNumber(format)) {
        item.counted = true;
      }
      read.list = item;
    }
    paragraphs.push(read);
  }
  const last = document.paragraphs.at(-1);
  if (last?.end.kind === 'paragraph' && paragraphs.at(-1)?.row === undefined) {
    paragraphs.push({ content: empty });
  }
  return paragraphs;
}
