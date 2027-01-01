/**
 * Tables among a document's paragraphs as a form holds them: each taken whole, and which cell of
 * a table as it was each cell of it now is. A cell has no identity, so the library lines cells
 * up by their words, as it does paragraphs.
 */
import { matches } from '../compare/diff.ts';
import type { ReadParagraph } from './edit-pieces.ts';
import type { CellLayout, TableAlignments, TableLayouts, TablePlace } from './edit-places.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { same } from '../rtf/rich-text.ts';
import { plainText } from '../compare/text-compare.ts';

/** A paragraph outside any table, or all of a table's. */
export interface Unit<T> {
  table: boolean;
  paragraphs: T[];
}

/** Whether a cell's paragraph comes after another's in one table, as a table's are in order. */
const follows = (cell: TablePlace, last: TablePlace) =>
  cell.table === last.table &&
  (cell.row - last.row || cell.column - last.column || cell.part - last.part) > 0;

/**
 * Paragraphs with each table's taken together. A table's are in order, by row, column and part,
 * so one that goes back starts another table, whatever number it says its table is.
 */
export function unitsOf<T extends WrittenParagraph>(paragraphs: T[]): Unit<T>[] {
  const units: Unit<T>[] = [];
  for (const paragraph of paragraphs) {
    const held = units.at(-1);
    const last = held?.paragraphs.at(-1)?.cell;
    if (held && paragraph.cell && last && follows(paragraph.cell, last)) {
      held.paragraphs.push(paragraph);
    } else {
      units.push({ table: paragraph.cell !== undefined, paragraphs: [paragraph] });
    }
  }
  return units;
}

/**
 * A table's paragraphs, in rows of cells, by the numbers they carry. The numbers only order
 * them: a table whose paragraphs name rows 0 and 2 has two rows, and each row has every column.
 */
export function gridOf<T extends WrittenParagraph>(paragraphs: T[]): T[][][] {
  const numbers = (pick: (cell: TablePlace) => number) =>
    [...new Set(paragraphs.map(({ cell }) => pick(cell!)))].toSorted((a, b) => a - b);
  const rows = numbers(({ row }) => row);
  const columns = numbers(({ column }) => column);
  const grid = rows.map(() => columns.map((): T[] => []));
  for (const paragraph of paragraphs) {
    const { row, column } = paragraph.cell!;
    grid[rows.indexOf(row)]![columns.indexOf(column)]!.push(paragraph);
  }
  return grid;
}

/** The whole numbers from `start` up to `end`. */
const upTo = (start: number, end: number) =>
  Array.from({ length: Math.max(0, end - start) }, (_, at) => start + at);

/**
 * For each element of `edited`, the element of `old` it was: what matches in order, then one
 * moved elsewhere, and then, between matches, what is left, by order, as changed where it was.
 */
function aligned<T>(old: T[], edited: T[], equal: (a: T, b: T) => boolean) {
  const from: (number | undefined)[] = edited.map(() => undefined);
  const runs = matches(old, edited, equal);
  for (const match of runs) {
    for (let at = 0; at < match.length; at += 1) {
      from[match.b + at] = match.a + at;
    }
  }
  const taken = new Set(from);
  edited.forEach((each, b) => {
    if (from[b] !== undefined) {
      return;
    }
    const a = old.findIndex((was, at) => !taken.has(at) && equal(was, each));
    if (a === -1) {
      return;
    }
    from[b] = a;
    taken.add(a);
  });
  let [a, b] = [0, 0];
  for (const match of [...runs, { a: old.length, b: edited.length, length: 0 }]) {
    const left = upTo(a, match.a).filter((at) => !taken.has(at));
    const unpaired = upTo(b, match.b).filter((at) => from[at] === undefined);
    unpaired.forEach((at, index) => (from[at] = left[index]));
    [a, b] = [match.a + match.length, match.b + match.length];
  }
  return from;
}

/** What a cell reads, wherever it is in its table. One with no paragraph reads as an empty one. */
const cellWords = (cell: WrittenParagraph[]) =>
  cell.length === 0 ? [''] : cell.map(({ text }) => plainText(text));

/**
 * Which cell of the old table each cell of the edited one was, if it was one: columns go by their
 * first row, and rows by what they hold in the columns that stayed.
 */
function pairCells<T extends WrittenParagraph>(old: T[][][], edited: WrittenParagraph[][][]) {
  const columns = aligned(old[0]!, edited[0]!, (a, b) => same(cellWords(a), cellWords(b)));
  const stayed = columns.flatMap((from, to) => (from === undefined ? [] : [{ from, to }]));
  const rows = aligned(
    old.map((row) => stayed.map(({ from }) => cellWords(row[from]!))),
    edited.map((row) => stayed.map(({ to }) => cellWords(row[to]!))),
    same,
  );
  return (row: number, column: number) => {
    const [fromRow, fromColumn] = [rows[row], columns[column]];
    if (fromRow === undefined || fromColumn === undefined) {
      return undefined;
    }
    return old[fromRow]![fromColumn]!;
  };
}

/** Whether a cell holds nothing: no paragraph, as in a row short of cells, or an empty one. */
const isEmpty = (cell: WrittenParagraph[]) =>
  cell.length === 0 || (cell.length === 1 && cell[0]!.text.length === 0);

/** The layouts a table's cells give, by row and cell, or none when no cell gives one. */
export function layoutsOf(grid: WrittenParagraph[][][]): TableLayouts | undefined {
  const layouts = grid.map((row) => row.map((cell) => cell[0]?.layout));
  return layouts.some((row) => row.some(Boolean)) ? layouts : undefined;
}

/** How the lines of a table's paragraphs line up, or none when no paragraph says it. */
export function alignmentsOf(grid: WrittenParagraph[][][]): TableAlignments | undefined {
  const alignments = grid.map((row) => row.map((cell) => cell.map(({ alignment }) => alignment)));
  return alignments.flat(2).some(Boolean) ? alignments : undefined;
}

/** Whether a paragraph asks its lines to line up another way than they did. */
const isRealigned = ([was, now]: [ReadParagraph, WrittenParagraph]) =>
  now.alignment !== undefined && now.alignment !== (was.alignment ?? 'left');

/** Whether two layouts give a cell one width and the same borders, which is all that an edit changes. */
const looksSame = (one: CellLayout, other: CellLayout | undefined) =>
  one.width === other?.width && same(one.borders, other.borders);

/** A paragraph of a table as it now is: one it held, by its place in the document, or a new one. */
export type CellParagraph = number | WrittenParagraph;

/**
 * A table as it now is, by the table it was: each paragraph that stayed with what it now holds,
 * the table's shape now, and the layouts and alignments its cells give. It also says whether the library makes
 * it again: its shape is another than it had, or a cell gives another layout or alignment than the
 * cell it was. A cell that held nothing and still holds nothing stays as it was.
 */
export function tableChange(before: ReadParagraph[], after: WrittenParagraph[]) {
  const old = gridOf(before);
  const pair = pairCells(old, gridOf(after));
  const kept: [ReadParagraph, WrittenParagraph][] = [];
  const layouts = layoutsOf(gridOf(after));
  const relaid = layouts?.some((row, at) =>
    row.some((layout, column) => layout && !looksSame(layout, pair(at, column)?.[0]?.layout)),
  );
  const rows = gridOf(after).map((row, at) =>
    row.map((cell, column): CellParagraph[] => {
      const was = pair(at, column) ?? [];
      if (cell.length !== was.length && isEmpty(cell) && isEmpty(was)) {
        return was.map(({ paragraph }) => paragraph);
      }
      return cell.map((paragraph, part) => {
        const source = was[part];
        if (!source) {
          return paragraph;
        }
        kept.push([source, paragraph]);
        return source.paragraph;
      });
    }),
  );
  const whole = old.map((row) => row.map((cell) => cell.map(({ paragraph }) => paragraph)));
  const reshaped = relaid === true || kept.some(isRealigned) || !same(rows, whole);
  return { kept, rows, layouts, alignments: alignmentsOf(gridOf(after)), reshaped };
}
