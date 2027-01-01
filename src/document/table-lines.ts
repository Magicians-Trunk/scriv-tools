/** The tables of a text among its lines, each with the caption above it or under it. */
import type { CompileFormat } from '../compile/compile-format.ts';
import type { OutputNode } from '../compile/output.ts';
import type { Line, TextInput } from './document-text.ts';
import type { TableLine } from './markdown-table.ts';
import type { ResolvedCell, ResolvedNode, ResolvedParagraph } from './resolve-markup.ts';
import { tableLeftOut } from './text-left-out.ts';

/** Whether a line is a caption, in the format's captions style. */
export const captionTest =
  ({ captionStyle }: CompileFormat) =>
  (line: Line | undefined): boolean =>
    line?.style !== undefined && !line.list && line.style === captionStyle;

/** The rows of the table that starts at a paragraph. */
export function tableRows(
  paragraphs: readonly ResolvedParagraph[],
  from: number,
): ResolvedCell[][] {
  const end = paragraphs.findIndex(
    ({ row }, at) => at > from && (row === undefined || paragraphs[at - 1]!.isLastRow),
  );
  return paragraphs.slice(from, end === -1 ? undefined : end).map(({ row }) => row!);
}

/**
 * Adds a table of `rows` to the lines, with the caption just above it, if there is one. It gives
 * back the table when a caption under it may still come.
 */
export function pushTable(
  rows: ResolvedCell[][],
  lines: Line[],
  input: TextInput,
  renderCell: (nodes: ResolvedNode[], source: number | undefined) => OutputNode[],
): TableLine | undefined {
  tableLeftOut(rows, input);
  const captionAbove = captionTest(input.format)(lines.at(-1)) ? lines.pop() : undefined;
  const table: TableLine = {
    rows: [],
    blankBefore: !captionAbove,
    blankAfter: true,
  };
  if (captionAbove) {
    table.caption = { nodes: captionAbove.nodes, above: true, source: captionAbove.source };
  }
  const line: Line = { nodes: [], list: false, typed: '', image: false, table };
  // A style that the first cell ends goes on the line before it: the table's, for its caption.
  if (captionAbove) {
    lines.push(line);
  }
  table.rows = rows.map((row) =>
    row.map((cell) => ({
      cell,
      paragraphs: cell.paragraphs.map((nodes, at) => renderCell(nodes, cell.indices[at])),
    })),
  );
  if (!captionAbove) {
    lines.push(line);
  }
  return captionAbove ? undefined : table;
}

/**
 * Adds a line of the text. `captioned` is the table above it, where the line is a caption: it goes
 * under that table, or under the next one where it stands between two, with nothing between them.
 */
export function pushLine(
  line: Line,
  lines: Line[],
  captioned: TableLine | undefined,
  isAboveTable: boolean,
): void {
  if (captioned) {
    captioned.blankAfter = false;
  }
  if (captioned && !isAboveTable) {
    captioned.caption = { nodes: line.nodes, above: false, source: line.source };
  } else {
    lines.push(line);
  }
}
