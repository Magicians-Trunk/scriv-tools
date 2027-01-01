/** The cells of a table's row, and the line breaks in them. */
import type { Nodes, Table, TableCell } from 'mdast';

/** What parts a table cell's paragraphs: a cell in Markdown is one line. */
export const CELL_BREAK = '<br>';

/** Each way to write that line break in HTML, such as `<br/>`. */
const CELL_BREAKS = /^<br\s*\/?>$/i;

/** A bar that ends no cell. */
const ESCAPED_BAR = String.raw`\|`;

/** Whether a node of a table cell is a line break in HTML. */
export const isCellBreak = (node: Nodes): boolean =>
  node.type === 'html' && CELL_BREAKS.test(node.value);

/** Code in a cell as a project holds it, whose bars keep the backslash that the file has. */
export const heldCode = (value: string): string => value.replaceAll('|', ESCAPED_BAR);

/** Code in a cell as Markdown reads it, with no backslash before a bar. */
export const readCode = (held: string): string => held.replaceAll(ESCAPED_BAR, '|');

/** Whether Markdown writes two texts of code in a cell alike, as it does a bar with a backslash and one without. */
export const isSameCode = (one: string, other: string): boolean =>
  readCode(one) === readCode(other);

/** The cells of a table's row, with an empty one for each that the row leaves out at its end. */
export const cellsOf = ({ children }: Table['children'][number], width: number): TableCell[] => [
  ...children,
  ...Array.from({ length: Math.max(width - children.length, 0) }, () => ({
    type: 'tableCell' as const,
    children: [],
  })),
];
