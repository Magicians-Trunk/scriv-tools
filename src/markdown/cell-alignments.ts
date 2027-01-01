/** How the lines of table cells line up, from the alignment row of a Markdown table and back. */
import type { TablePlace } from '../edit/edit-places.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { Alignment } from '../rtf/rich-text.ts';
import type { Form } from './markdown-form.ts';
import type { TextBlock } from './markdown-tree.ts';

/** How the lines of a paragraph line up. One that says nothing starts them at the left. */
const alignmentOf = ({ alignment = 'left' }: Pick<WrittenParagraph, 'alignment'>) => alignment;

/** An alignment as a table's alignment row says it. It says no justified one. */
const said = (alignment: Alignment) => (alignment === 'justified' ? 'left' : alignment);

/** The alignment that a paragraph gives the column of its cell, where the alignment row shows it. */
export function shownAlignment({
  alignment,
  cell,
}: WrittenParagraph): Pick<TextBlock, 'alignment'> {
  const isShown = cell?.row === 0 && (alignment === 'center' || alignment === 'right');
  return isShown ? { alignment } : {};
}

/** A column of a table among some paragraphs' tables. */
const columnKey = ({ table, column }: TablePlace) => `${table} ${column}`;

/**
 * How each column of the paragraphs' tables lines up: as the last paragraph of its cell in the
 * first row does. It is by the table and the column.
 */
export const headingAlignments = (paragraphs: readonly WrittenParagraph[]) =>
  new Map(
    paragraphs.flatMap((paragraph) =>
      paragraph.cell?.row === 0
        ? [[columnKey(paragraph.cell), alignmentOf(paragraph)] as const]
        : [],
    ),
  );

/** How the column of a table cell's paragraph lines up, by the headings that `headingAlignments` gives. */
export const columnIn = (
  headings: ReadonlyMap<string, Alignment>,
  { cell }: WrittenParagraph,
): Alignment | undefined => cell && headings.get(columnKey(cell));

/**
 * How the lines of a cell's paragraph line up once the alignment row says `now` of its column. The
 * row speaks for the paragraphs that line up as the column did, so one with an alignment of its own
 * keeps it, and each does where the row says what it said.
 */
const inColumn = (was: WrittenParagraph, column: Alignment | undefined, now: Alignment) =>
  column === undefined || now === said(column) || alignmentOf(was) !== column ? was.alignment : now;

/**
 * How a table cell's lines line up, where the alignment row speaks for a whole column. A new cell
 * takes that of the cell above it, and in the first row the one that the alignment row says.
 * Where the Markdown does not show the alignments, a row that says none leaves it.
 */
export function cellAlignment(
  { alignment, shape }: TextBlock,
  was: WrittenParagraph | undefined,
  { fits, showsAlignments }: Pick<Form, 'fits' | 'showsAlignments'>,
  headings: ReadonlyMap<string, Alignment>,
): Pick<WrittenParagraph, 'alignment'> {
  const now = alignment ?? (fits !== undefined || showsAlignments ? 'left' : undefined);
  if (was?.cell === undefined) {
    const isHeading = shape.kind === 'cell' && shape.row === 0;
    return isHeading && now !== undefined && now !== 'left' ? { alignment: now } : {};
  }
  const kept = now === undefined ? was.alignment : inColumn(was, columnIn(headings, was), now);
  return kept === undefined ? {} : { alignment: kept };
}

/**
 * The paragraphs of a cell as the item holds them, lined up as the alignment row of the table now
 * says of their column.
 *
 * @param held - The cell's paragraphs, as the item holds them.
 * @param column - How the column lined up.
 * @param now - How the column lines up now.
 */
export const heldAligned = (
  held: readonly WrittenParagraph[],
  column: Alignment | undefined,
  now: Alignment = 'left',
): WrittenParagraph[] =>
  held.map((paragraph) => {
    const alignment = inColumn(paragraph, column, said(now));
    return alignment === undefined ? paragraph : { ...paragraph, alignment };
  });
