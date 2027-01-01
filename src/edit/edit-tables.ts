/** Typed edits on a document's tables: a new one, and rows and columns added or taken away. */
import type { DocumentText } from '../document/document.ts';
import { insertParagraphsIn, startDocument } from './edit.ts';
import { endAtParagraphEnd, join, openFrom, openWhere } from './edit-markers.ts';
import type { Open, OpenAt, Paragraph } from './edit-markers.ts';
import { renumberLists } from './edit-lists.ts';
import { EditError, firstText, inlineNodes, paragraphAt } from './edit-pieces.ts';
import { plainNeighbour } from './plain-neighbour.ts';
import type { Styles } from './edit-pieces.ts';
import { unstyledText } from './edit-styles.ts';
import { cellWidth, cutsTable, isNested, NOTE_ACROSS } from './edit-places.ts';
import type { CellLayout, TableLooks } from './edit-places.ts';
import { inOneStep } from './in-one-step.ts';
import { evened, keepsNotes, keptIn, tableRefusal } from './table-shape.ts';
import type { NewCellParagraph, TableParagraph, TableRowHeld, TableShape } from './table-shape.ts';
import { withoutLooks } from '../rtf/font-faces.ts';
import { headingTagOf } from '../rtf/markup.ts';
import type { PlainLook } from '../rtf/plain-look.ts';
import type {
  Alignment,
  Border,
  CharacterFormat,
  ParagraphFormat,
  TableCell,
  TableRow,
} from '../rtf/rich-text.ts';

/** A cell or row border that draws nothing, as Scrivener writes a new table's. */
const NO_BORDER: Border = { style: 'brdrnil' };

/** How wide a new table's columns are, in twips. */
const COLUMN_WIDTH = 2160;

/** A new table's row, as Scrivener writes one. */
const NEW_ROW: TableRow = {
  depth: 1,
  flags: 1,
  gap: 108,
  left: -108,
  borders: { left: NO_BORDER, right: NO_BORDER },
  cells: [],
};

/** A new table's cell, as Scrivener writes one. */
const NEW_CELL: TableCell = {
  right: COLUMN_WIDTH,
  verticalAlign: 'top',
  noShading: true,
  borders: { top: NO_BORDER, left: NO_BORDER, bottom: NO_BORDER, right: NO_BORDER },
  padding: { left: 100, right: 100 },
  gap: true,
};

/** The layout of a new table's cell, as `shapeTable` gives each cell that has none. */
export const NEW_CELL_LAYOUT: CellLayout = { width: COLUMN_WIDTH, borders: NEW_CELL.borders };

/** A new table's paragraph format, as Scrivener writes one. */
const NEW_FORMAT: ParagraphFormat = {
  table: { depth: 1, inTable: true },
  defaultTab: 720,
  tightenFactor: 0,
};

/** A cell's layout, and how wide it is in its row. */
interface Laid {
  cell: TableCell;
  width: number;
}

/** A row's cell by its place, with its width. */
function laidOut(row: TableRow, at: number): Laid | undefined {
  const cell = row.cells[at];
  return cell && { cell, width: cellWidth(row, at) };
}

/** The layout a new cell takes: of the cell at its place in a row, or that row's last. */
function copiedCell(row: TableRow, column: number): Laid {
  const laid = laidOut(row, column) ?? laidOut(row, row.cells.length - 1);
  const { merge: _, ...cell } = laid?.cell ?? NEW_CELL;
  return { cell, width: laid?.width ?? COLUMN_WIDTH };
}

/** A row of a table, in the document: its layout, and its paragraphs by cell. */
interface HeldRow extends TableRowHeld {
  layout: TableRow;
}

/** A table's rows. A cell holds the paragraphs of a table inside it as its own. */
function rowsIn({ paragraphs }: DocumentText, first: number, count: number): HeldRow[] {
  const rows: HeldRow[] = [];
  let cell: number[] = [];
  let cells: number[][] = [];
  let layout = NEW_ROW;
  let holdsTable = false;
  for (let index = first; index < first + count; index += 1) {
    const paragraph = paragraphs[index]!;
    const { row, end } = paragraph;
    cell.push(index);
    if (isNested(paragraph)) {
      holdsTable = true;
      continue;
    }
    layout = row ?? layout;
    if (end.kind === 'paragraph') {
      continue;
    }
    cells.push(cell);
    cell = [];
    if (end.kind === 'row') {
      const isMerged = layout.cells.some(({ merge }) => merge);
      rows.push({ layout, cells, isMerged, holdsTable });
      cells = [];
      holdsTable = false;
    }
  }
  return rows;
}

/** Where a paragraph kept is: its row's layout and its column. */
type Places = Map<number, { layout: TableRow; column: number }>;

/**
 * A row's layout: each cell kept as it was, each new one like the row it follows, and each given
 * a layout as wide as that says, with its borders.
 */
function rowLayout(
  row: TableParagraph[][],
  follows: TableRow,
  places: Places,
  given: (CellLayout | undefined)[] = [],
  isNew = false,
): TableRow {
  const { lastRow: _, ...layout } = follows;
  let right = 0;
  const cells = row.map((paragraphs, column) => {
    const place = places.get(keptIn(paragraphs) ?? -1);
    const laid = (place && laidOut(place.layout, place.column)) ?? copiedCell(follows, column);
    const own = given[column];
    right += own?.width ?? laid.width;
    return {
      ...laid.cell,
      ...(own ? { borders: own.borders } : {}),
      // A new table can be one that Undo puts back, with its merged cells.
      ...(isNew && own?.merge ? { merge: own.merge } : {}),
      right,
    };
  });
  return { ...layout, cells };
}

/** A paragraph's format with its lines lined up another way. With none given, it stays. */
function aligned(format: ParagraphFormat, side: Alignment | undefined): ParagraphFormat {
  if (side === undefined) {
    return format;
  }
  const { alignment: _, ...rest } = format;
  return side === 'left' ? rest : { ...rest, alignment: side };
}

/** Whether a new paragraph of a cell is in a paragraph style, a heading or a list. */
const isShaped = ({ style, level, list }: NewCellParagraph) =>
  style !== undefined || level !== undefined || list !== undefined;

/** Whether a paragraph of a cell can give a plain one its look: it starts no style, and is no list item. */
const isPlain = ({ format, content }: Paragraph) =>
  format.list === undefined &&
  !content.some(
    (node) => (node.kind === 'style' && node.scope === 'paragraph') || headingTagOf(node),
  );

/**
 * Adds a paragraph in a style, a heading or a list to the end of a cell. What it starts, it ends
 * before its own mark, so no style goes on into the next cell. `open` is what is open where the cell
 * starts, and `look` is how plain text in the cell looks.
 */
async function addShaped(
  project: Styles,
  document: DocumentText,
  cell: Paragraph[],
  paragraph: NewCellParagraph,
  look: PlainLook,
  open: Open,
): Promise<void> {
  // The cell as a document of its own, which numbers its styles and lists as the whole one does.
  const alone: DocumentText = { ...document, paragraphs: cell };
  const opens: OpenAt = (at) => openFrom(alone, 0, open, at);
  await insertParagraphsIn(project, alone, cell.length, [paragraph], look, opens);
  const added = cell.at(-1)!;
  const { naturalDirection, ...format } = added.format;
  // Without a style, the text keeps the direction of the cell's.
  const isNatural = paragraph.style === undefined ? look.format.naturalDirection : naturalDirection;
  added.format = {
    ...format,
    ...(isNatural === undefined ? {} : { naturalDirection: isNatural }),
    table: { depth: 1, inTable: true },
  };
}

/**
 * A row's cells: a paragraph kept keeps all it holds, and a new one looks like the cell above, in
 * the style, the heading or the list that it names. It makes one paragraph after another. `open` is
 * what is open where the row starts.
 */
async function rowCells(
  project: Styles,
  document: DocumentText,
  row: TableParagraph[][],
  above: Paragraph[][],
  look: CharacterFormat,
  open: Open,
  alignments: (Alignment | undefined)[][] = [],
): Promise<Paragraph[][]> {
  const cells: Paragraph[][] = [];
  let starts = open;
  for (const [column, paragraphs] of row.entries()) {
    const beside = above[column] ?? above.at(-1);
    const over = beside?.find(isPlain);
    const near = over && unstyledText(over.content, {})?.format;
    const format = near ? withoutLooks(near, document.fonts) : look;
    const cell: Paragraph[] = [];
    for (const [part, paragraph] of paragraphs.entries()) {
      const side = alignments[column]?.[part];
      if (typeof paragraph === 'number') {
        const { row: _, ...kept } = paragraphAt(document, paragraph);
        // The nodes go in a list of the cell's own: an edit of the cell can take a marker from it.
        cell.push({
          ...kept,
          content: [...kept.content],
          format: aligned(kept.format, side),
          end: { format: kept.end.format, kind: 'paragraph' },
        });
      } else if (isShaped(paragraph)) {
        const plain = { format: over?.format ?? NEW_FORMAT, character: format };
        await addShaped(project, document, cell, paragraph, plain, starts);
        cell.at(-1)!.format = aligned(cell.at(-1)!.format, side);
      } else {
        cell.push({
          format: aligned(over?.format ?? NEW_FORMAT, side ?? beside?.[0]?.format.alignment),
          content: await inlineNodes(project, document, paragraph.text, format),
          end: { kind: 'paragraph', format },
        });
      }
    }
    cells.push(cell);
    starts = openFrom({ paragraphs: cell }, 0, starts, cell.length);
  }
  cells.forEach((cell, column) => {
    for (const each of cell) {
      each.end = { ...each.end, kind: 'paragraph' };
    }
    const last = cell.at(-1)!;
    last.end = { ...last.end, kind: column === cells.length - 1 ? 'row' : 'cell' };
  });
  return cells;
}

/**
 * The paragraphs of a table that a change to its shape is about: those that came, those that went,
 * and each list item that now stands before one of its list that it stood after. The numbers of any
 * other list stay as they are.
 */
function itemsChanged(
  first: number,
  shape: readonly TableParagraph[],
  was: readonly Paragraph[],
  now: readonly Paragraph[],
): Paragraph[] {
  const kept = new Set(shape);
  const last = new Map<number, number>();
  const cameOrMoved = now.filter(({ format: { list } }, at) => {
    const place = shape[at]!;
    if (typeof place !== 'number') {
      return true;
    }
    if (!list) {
      return false;
    }
    const before = last.get(list.override) ?? -1;
    last.set(list.override, Math.max(before, place));
    return place < before;
  });
  return [...was.filter((_, at) => !kept.has(first + at)), ...cameOrMoved];
}

/**
 * Makes `count` paragraphs from `first`, all of one table, into a table of this shape. With none,
 * it adds a new table before the paragraph at `first`. A cell kept keeps its layout, and a new one
 * takes that of the cell above it, or the last of the row above. Column widths stay, so a table
 * given a column grows, unless `looks` gives a cell its width and borders, by row and cell. It can
 * also say how the lines of a cell's paragraphs line up.
 * A table with merged cells takes a new row only at its end, and its rows with merged cells must stay
 * as they are. A note that runs across paragraphs, also into the table, must stay whole. An edit that
 * stops leaves the document as it was.
 */
export const shapeTable = (
  project: Styles,
  document: DocumentText,
  first: number,
  count: number,
  shape: TableShape,
  plain?: PlainLook,
  looks?: TableLooks,
): Promise<void> =>
  inOneStep(document, (copy) => shapeTableIn(project, copy, first, count, shape, plain, looks));

/**
 * Shapes a table as `shapeTable` does, as it goes, in a document that its caller drops if it stops.
 * It makes one row after another, as each takes the look and the layout of the row above. Given
 * `opens`, it takes what is open where a paragraph starts from that, and reads none of the
 * paragraphs before `first`.
 */
export async function shapeTableIn(
  project: Styles,
  document: DocumentText,
  first: number,
  count: number,
  shape: TableShape,
  plain?: PlainLook,
  { layouts = [], alignments = [] }: TableLooks = {},
  opens?: OpenAt,
): Promise<void> {
  if (cutsTable(document, first) || cutsTable(document, first + count)) {
    throw new EditError('A table changes as a whole, and none can go inside another.');
  }
  if (shape.flat().length === 0) {
    throw new EditError('A table has at least one cell.');
  }
  const rows = evened(shape);
  if (!keepsNotes(document, first, count, rows)) {
    throw new EditError(NOTE_ACROSS);
  }
  const held = rowsIn(document, first, count);
  const refusal = tableRefusal(held, rows);
  if (refusal !== undefined) {
    throw new EditError(refusal);
  }
  startDocument(project, document);
  const places: Places = new Map();
  for (const { layout, cells } of held) {
    cells.forEach((cell, column) => {
      for (const index of cell) {
        places.set(index, { layout, column });
      }
    });
  }
  const neighbour = firstText(plainNeighbour(document, first, false, opens)?.content ?? [])?.format;
  const look = neighbour ? withoutLooks(neighbour, document.fonts) : (plain?.character ?? {});
  let follows = held[0]?.layout ?? NEW_ROW;
  let above: Paragraph[][] = [];
  const before = openWhere(document, first, opens);
  const after = openFrom(document, first, before, first + count);
  // A table's first cell holds no paragraph style, so what is open ends before a new table.
  let open = count === 0 ? {} : before;
  const built: Paragraph[] = [];
  for (const [at, row] of rows.entries()) {
    follows = places.get(keptIn(row.flat()) ?? -1)?.layout ?? follows;
    follows = rowLayout(row, follows, places, layouts[at], count === 0);
    above = await rowCells(project, document, row, above, look, open, alignments[at]);
    above[0]![0]!.row = follows;
    built.push(...above.flat());
    open = openFrom({ paragraphs: above.flat() }, 0, open, above.flat().length);
  }
  const last = built.at(-1)!;
  last.end = { ...last.end, lastRow: true };
  const { format } = last.end;
  const previous = document.paragraphs[first - 1];
  if (count === 0 && previous !== undefined) {
    endAtParagraphEnd(previous, before, {}, format);
  }
  const replaced = document.paragraphs.splice(first, count, ...built);
  if (previous?.end.kind === 'document') {
    previous.end = { ...previous.end, kind: 'paragraph' };
  }
  join(document, first + built.length, open, after, format);
  renumberLists(document, itemsChanged(first, rows.flat(2), replaced, built));
}
