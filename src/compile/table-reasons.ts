/** Why the compile can't write a table as a file has it, and what to change in the file. */
import type { Nodes, Table, TableCell } from 'mdast';
import type { ScrivenerModel } from '../project/model.ts';
import { heldPlace } from '../markdown/split-lists.ts';
import { markdownTree } from '../markdown/markdown-tree.ts';
import { asTypedBy } from '../markdown/typed-text.ts';
import { escapedMarks } from '../document/resolve-markup.ts';
import { isCellBreak } from '../markdown/table-cells.ts';
import { holdsStyled } from '../markdown/look-losses.ts';
import { isHeadingAlone } from '../markdown/one-row-tables.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { isChanged } from './list-reasons.ts';

/** A form of a table that the compile doesn't write, in words, with what to do. */
const TABLE_FORMS = {
  heading:
    'The compile writes a table of one row under its alignment row, so a table of a heading row alone has no place. To bring the table in, put its alignment row first, or add a row under it.',
  lines:
    'The compile escapes the marks of a line break in HTML, and writes the paragraphs of a table cell on one line. So a line break in a cell has no place. To bring the table in, write the cell on one line, or give the second line a row of its own.',
  wide: 'A row of the table has more cells than its heading row, and Markdown does not show those cells. To bring the table in, give the heading row a cell for each column, or take the extra cells away.',
  styles:
    'Text in a project takes one character style, and no style writes all the marks that some text in a table cell has. To bring the table in, give that text one of them.',
  space:
    'The compile takes the spaces at the start of a table cell away, a no-break space too, so such a space has no place. To bring the table in, take the space away.',
  struck:
    'The compile writes no marks for text that is struck through, so such text in a table cell has no place. To bring the table in, take the tildes away.',
};

/** A space at the start of a cell that Markdown reads as text of the cell. */
const SPACE_FIRST = /^\s/;

/** A form of a table that the compile doesn't write. */
type TableForm = keyof typeof TABLE_FORMS;

/** Whether a node, or a node in it, is one that `is` finds. */
const holds = (node: Nodes, is: (node: Nodes) => boolean): boolean =>
  is(node) || ('children' in node && node.children.some((child) => holds(child, is)));

/** The marks of text that is bold and italic at once, as the compile writes them. */
const BOTH_MARKS = '***';

/** Markdown with tables, and what the compile of its project writes. */
export interface TableText {
  markdown: string;
  /** Whether the compile writes `***` around text that is bold and italic at once. */
  writesBoth: boolean;
  /** Whether the compile writes the marks of a look around code and other looks in it. */
  writesAround: boolean;
  /** Whether the compile writes the marks of struck-through text. */
  writesStruck: boolean;
  /** Whether the compile writes a line break in HTML as it stands. */
  writesBreaks: boolean;
}

/** Which marks of looks the compile of a project writes in a table. */
export const marksWritten = ({
  settings,
  format,
}: ScrivenerModel): Omit<TableText, 'markdown'> => ({
  writesBoth:
    settings.text.richText !== undefined ||
    [...format.styles.values()].some(({ prefix }) => prefix === BOTH_MARKS),
  writesAround: format.markdown?.looksAroundCode === true,
  writesStruck: format.writesStruck === true,
  writesBreaks: asTypedBy(escapedMarks(settings.text.richText)) !== false,
});

/** Whether text has the marks of more than one look, which no one style writes. */
function isStacked(node: Nodes, { markdown, writesBoth, writesAround }: TableText): boolean {
  if (writesAround || (node.type !== 'strong' && node.type !== 'emphasis')) {
    return false;
  }
  const [inner] = node.children;
  // The marks of both around all of the text are those of one style.
  const isOneLook =
    writesBoth &&
    node.children.length === 1 &&
    (inner!.type === 'strong' || inner!.type === 'emphasis') &&
    markdown.startsWith(BOTH_MARKS, node.position!.start.offset);
  return holdsStyled(isOneLook ? inner.children : node.children);
}

/** The forms of a cell that the compile doesn't write. */
const cellForms = (cell: TableCell, text: TableText): TableForm[] => [
  ...(!text.writesBreaks && holds(cell, isCellBreak) ? (['lines'] as const) : []),
  ...(cell.children[0]?.type === 'text' && SPACE_FIRST.test(cell.children[0].value)
    ? (['space'] as const)
    : []),
  ...(holds(cell, (node) => isStacked(node, text)) ? (['styles'] as const) : []),
  ...(!text.writesStruck && holds(cell, ({ type }) => type === 'delete')
    ? (['struck'] as const)
    : []),
];

/** The forms of a table that the compile doesn't write. */
const tableForms = (table: Table, text: TableText): TableForm[] => [
  ...(isHeadingAlone(table) ? (['heading'] as const) : []),
  ...rowForms(table, text),
];

/** The forms of the rows of a table that the compile doesn't write. */
const rowForms = ({ align, children }: Table, text: TableText): TableForm[] => [
  ...(children.some((row) => row.children.length > align!.length) ? (['wide'] as const) : []),
  ...children.flatMap((row) => row.children.flatMap((cell) => cellForms(cell, text))),
];

/**
 * Why the compile can't write the tables in some changes, each reason once. None where it writes
 * them.
 *
 * @param text - The file now, and what the compile writes.
 * @param changes - The changes that compile otherwise.
 */
export function tableReasons(text: TableText, changes: readonly CompiledChange[]) {
  const forms = markdownTree(text.markdown).children.flatMap((block) =>
    block.type === 'table' && heldPlace(block) === undefined && isChanged(block, changes)
      ? tableForms(block, text)
      : [],
  );
  return [...new Set(forms)].map((form) => ({
    reason: 'refused' as const,
    why: TABLE_FORMS[form],
  }));
}

/** Whether the block at a place in the compiled text is a table of one row. */
function startsWithOneRow(text: string, at: number): boolean {
  const [block] = markdownTree(text.slice(at)).children;
  return block?.type === 'table' && block.children.length === 1;
}

/**
 * Whether a change brings a table of a heading row alone, or takes the other rows of a table away. The
 * compile writes the row under the alignment row, where Markdown shows no table, so the change does not
 * come in. A table that the project holds with one row stays as it is.
 */
export function bringsHeadingAlone(was: string, markdown: string, change: CompiledChange): boolean {
  const { now } = change;
  const [block] = now ? markdownTree(markdown.slice(now.start, now.end)).children : [];
  return (
    block?.type === 'table' &&
    isHeadingAlone(block) &&
    !(change.was && startsWithOneRow(was, change.was.start))
  );
}
