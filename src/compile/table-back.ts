/**
 * A table of an item's text, read back from a compiled file: each cell of more than one paragraph,
 * which the compile writes on one line, and each caption, which the compile writes under its table.
 */
import { plainText } from '../compare/text-compare.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { TablePlace } from '../edit/edit-places.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { columnIn, headingAlignments, heldAligned } from '../markdown/cell-alignments.ts';

/**
 * A change to the words of a table cell of more than one paragraph. The compile writes a cell's
 * paragraphs on one line, joined by spaces, so where each one starts can't be told.
 */
export class JoinedCellError extends EditError {
  constructor() {
    super(
      'The compile writes the paragraphs of a table cell on one line, so where each starts cannot be told.',
    );
    this.name = 'JoinedCellError';
  }
}

/** A table cell's place among the cells of a text: its table, its row and its column. */
const cellKey = (table: number, { row, column }: TablePlace) => `${table}:${row}:${column}`;

/**
 * The cells among an item's paragraphs, by their places among the tables of those paragraphs, each
 * with its paragraphs as the item holds them.
 */
function cellsOf(shown: readonly WrittenParagraph[]): Map<string, WrittenParagraph[]> {
  const tables = [...new Set(shown.flatMap(({ cell }) => (cell ? [cell.table] : [])))];
  const cells = new Map<string, WrittenParagraph[]>();
  for (const paragraph of shown) {
    if (paragraph.cell !== undefined) {
      const key = cellKey(tables.indexOf(paragraph.cell.table), paragraph.cell);
      cells.set(key, [...(cells.get(key) ?? []), paragraph]);
    }
  }
  return cells;
}

/**
 * The words of each cell of paragraphs read back, by its place. A Markdown table holds one
 * paragraph in each cell, so each cell read back is one paragraph.
 */
const cellWords = (paragraphs: readonly WrittenParagraph[]) =>
  new Map(
    paragraphs.flatMap(({ cell, text }) =>
      cell === undefined ? [] : [[cellKey(cell.table, cell), plainText(text)] as const],
    ),
  );

/**
 * Paragraphs read back from a stretch's compiled text, as it was and with the changes, with each
 * cell of more than one paragraph as the item holds it. The compile writes such a cell's
 * paragraphs on one line, so a read gives them as one. Where its words did not change, its
 * paragraphs stay as they were, but for a new alignment of their column.
 *
 * @param was - The paragraphs read back from the stretch's compiled text as it was.
 * @param now - The paragraphs read back from the stretch's compiled text with the changes.
 * @param shown - The stretch's paragraphs as the item holds them.
 * @returns The two reads, each cell of more than one paragraph as the item holds it.
 * @throws {@link JoinedCellError} When the words of such a cell changed.
 */
export function withJoinedCells(
  was: WrittenParagraph[],
  now: WrittenParagraph[],
  shown: readonly WrittenParagraph[],
): { was: WrittenParagraph[]; now: WrittenParagraph[] } {
  const joined = new Map([...cellsOf(shown)].filter(([, parts]) => parts.length > 1));
  const before = cellWords(was);
  const after = cellWords(now);
  if ([...joined.keys()].some((key) => before.get(key) !== after.get(key))) {
    throw new JoinedCellError();
  }
  const columns = headingAlignments(shown);
  const kept = (paragraphs: WrittenParagraph[]) => {
    const headings = headingAlignments(paragraphs);
    return paragraphs.flatMap((paragraph) => {
      const { cell } = paragraph;
      const parts = cell && joined.get(cellKey(cell.table, cell));
      if (parts === undefined) {
        return [paragraph];
      }
      return heldAligned(parts, columnIn(columns, parts[0]!), columnIn(headings, paragraph));
    });
  };
  return { was: kept(was), now: kept(now) };
}

/**
 * Paragraphs read back with each table's caption where the item holds it. The compile writes a
 * caption under its table, also one whose paragraph is above the table, so a read gives each
 * caption under its table. Where the item holds the caption above the table, it goes back there.
 *
 * @param read - The paragraphs read back from a stretch's compiled text.
 * @param shown - The stretch's paragraphs as the item holds them.
 * @param caption - The format's caption style, if it has one.
 * @returns The paragraphs, with each caption where the item holds it.
 */
export function captionsInPlace(
  read: WrittenParagraph[],
  shown: readonly WrittenParagraph[],
  caption: string | undefined,
): WrittenParagraph[] {
  if (caption === undefined) {
    return read;
  }
  const tables = [...new Set(shown.flatMap(({ cell }) => (cell ? [cell.table] : [])))];
  const placed = [...read];
  for (const [at, table] of tables.entries()) {
    const first = shown.findIndex(({ cell }) => cell?.table === table);
    const last = placed.findLastIndex(({ cell }) => cell?.table === at);
    const under = placed[last + 1];
    if (first > 0 && shown[first - 1]!.style === caption && under?.style === caption) {
      placed.splice(last + 1, 1);
      placed.splice(
        placed.findIndex(({ cell }) => cell?.table === at),
        0,
        under,
      );
    }
  }
  return placed;
}

/**
 * The words of a cell in a style that the format writes text for, without that text: what stands
 * around the item's words in the compile at the last commit.
 */
function withoutStyleText(held: WrittenParagraph, was: string, now: string): WrittenParagraph {
  const words = plainText(held.text);
  const start = was.indexOf(words);
  const before = was.slice(0, start);
  const after = was.slice(start + words.length);
  const isAround = now.length >= before.length + after.length;
  if (held.text.length !== 1 || !isAround || !now.startsWith(before) || !now.endsWith(after)) {
    throw new EditError(
      'The compile writes the text of a paragraph style in this table cell, and the change is not in plain words between that text.',
    );
  }
  const text = now.slice(before.length, now.length - after.length);
  return { ...held, text: [{ ...held.text[0]!, text }] };
}

/**
 * Paragraphs read back from a stretch's compiled text, as it was and with the changes, with each
 * table cell in a style that the format writes text for as the item holds it, but its new words.
 *
 * @param was - The paragraphs read back from the stretch's compiled text as it was.
 * @param now - The paragraphs read back from the stretch's compiled text with the changes.
 * @param shown - The stretch's paragraphs as the item holds them.
 * @param marked - The styles that the format writes text for.
 * @returns The two reads, with no text of a style in a cell.
 * @throws {@link EditError} When a change to such a cell is not in its plain words.
 */
export function withStyledCells(
  { was, now }: { was: WrittenParagraph[]; now: WrittenParagraph[] },
  shown: readonly WrittenParagraph[],
  marked: ReadonlySet<string>,
): { was: WrittenParagraph[]; now: WrittenParagraph[] } {
  const styled = new Map(
    [...cellsOf(shown)].flatMap(([key, [held, ...more]]) =>
      more.length === 0 && held!.style !== undefined && marked.has(held!.style)
        ? [[key, held!] as const]
        : [],
    ),
  );
  const before = cellWords(was);
  const unstyled = (paragraph: WrittenParagraph): WrittenParagraph => {
    const { cell, text } = paragraph;
    const key = cell && cellKey(cell.table, cell);
    const held = key === undefined ? undefined : styled.get(key);
    const words = key === undefined ? undefined : before.get(key);
    return held && words !== undefined ? withoutStyleText(held, words, plainText(text)) : paragraph;
  };
  return { was: was.map(unstyled), now: now.map(unstyled) };
}
