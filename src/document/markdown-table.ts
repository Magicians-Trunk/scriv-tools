/** A table of the compiled text, written in MultiMarkdown. */
import type { ParagraphSpacing } from '../compile/sample-spacing.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import { BoundText } from '../rtf/bound-text.ts';
import type { Edit } from '../rtf/bound-edits.ts';
import { dashCell, isMeasured } from './markdown-style.ts';
import type { MarkdownStyle } from './markdown-style.ts';
import type { OutputNode } from '../compile/output.ts';
import type { CellMark } from '../rtf/bound-marks.ts';
import type { ResolvedCell, ResolvedParagraph } from './resolve-markup.ts';

/** A table as a line of the compiled text, with any caption. */
export interface TableLine {
  rows: { cell: ResolvedCell; paragraphs: OutputNode[][] }[][];
  /**
   * The caption: its text, whether its paragraph was above the table, and which of the document's
   * paragraphs it is.
   */
  caption?: { nodes: OutputNode[]; above: boolean; source?: number };
  /** Whether the table stands apart from the line before and the line after. */
  blankBefore: boolean;
  blankAfter: boolean;
}

/**
 * A table in MultiMarkdown. The header runs to the first row with no merged cells, and that row
 * sets each column's alignment. Scrivener also adds a space after a cell whose alignment differs
 * from the first row's cell above it. It does so only under the first row's first two cells (a
 * merged pair counts as one), and never to an empty cell. A table of one row has the alignment row
 * first. A row that continues cells merged down from the row above goes onto that row's line. Where
 * every row has merged cells, the header is the first row alone, as the first row makes a header
 * and sets the alignment. A cell of the first row that continues a row above it, which is not
 * there, is a cell of its own. Where `style` takes the width of the dash row from the text, each
 * cell has a mark, which `measuredTables` reads once the text is final. A table with merged cells
 * has none.
 */
export function renderTable(
  table: TableLine['rows'],
  write: (nodes: OutputNode[]) => BoundText,
  sourced: (content: BoundText, source: number | undefined) => BoundText,
  style: MarkdownStyle = {},
): BoundText {
  const rows = table.map((row, index) =>
    row.map(({ cell }) =>
      index === 0 && cell.merge === 'below' ? { ...cell, merge: 'none' as const } : cell,
    ),
  );
  const [first = []] = rows;
  const unmerged = rows.findIndex((row) => row.every((cell) => cell.merge === 'none'));
  const headerEnd = Math.max(unmerged, 0);
  const alignments = rows[headerEnd]!.map((cell) => cell.alignment);
  const isMarked =
    isMeasured(style) && rows.every((row) => row.every(({ merge }) => merge === 'none'));
  const cellOf = (
    { row, column, alignment }: Pick<CellMark, 'row' | 'column' | 'alignment'>,
    content: string | BoundText,
  ) =>
    isMarked
      ? BoundText.marked(content, {
          kind: 'cell',
          row,
          column,
          alignment,
          // The dash row of a table of one row comes first.
          ...(column === 0 && row === (rows.length === 1 ? 'dashes' : 0) ? { opens: true } : {}),
        })
      : content;
  // The first row's cell each column falls under, where a merged pair counts as one cell.
  let owner = -1;
  const firstRowCell = first.map((cell) => (cell.merge === 'rest' ? owner : (owner += 1)));
  const cellText = (column: number, index: number) => {
    const { paragraphs: rendered } = table[index]![column]!;
    const cell = rows[index]![column]!;
    if (cell.merge === 'rest') {
      return BoundText.of('|');
    }
    const paragraphs = rendered.map((nodes, at) => sourced(write(nodes), cell.indices[at]));
    const content = onOneLine(paragraphs);
    const padded =
      index > 0 &&
      content.text !== '' &&
      (firstRowCell[column] ?? 2) < 2 &&
      cell.alignment !== first[column]?.alignment;
    const spaced = BoundText.join([
      ' ',
      BoundText.trimmed(content, 'start'),
      padded && !isMarked ? '  ' : ' ',
    ]);
    return BoundText.join([cellOf({ row: index, column, alignment: cell.alignment }, spaced), '|']);
  };
  const alignmentRow = BoundText.join([
    '|',
    ...alignments.flatMap((alignment, column) => [
      cellOf({ row: 'dashes', column, alignment }, dashCell(style, alignment)),
      '|',
    ]),
  ]);
  const lines: BoundText[][] = rows.length === 1 ? [[alignmentRow]] : [];
  let rowLine: BoundText[] = [];
  rows.forEach((row, index) => {
    const cells = row.flatMap((cell, column) =>
      cell.merge === 'below' ? [] : [cellText(column, index)],
    );
    // A row that continues cells merged down from the row above goes onto that row's line.
    if (row.some((cell) => cell.merge === 'below')) {
      rowLine.push(...cells);
    } else {
      rowLine = [BoundText.of('|'), ...cells];
      lines.push(rowLine);
    }
    if (index === headerEnd && rows.length > 1) {
      lines.push([alignmentRow]);
    }
  });
  return BoundText.join(
    lines.map((line) => BoundText.join(line)),
    '\n',
  );
}

/** Each line's end, or break inside a paragraph, of a cell's text. */
const LINE_ENDS = new RegExp(`\\n|${LINE_BREAK}`, 'g');

/**
 * A cell's paragraphs on the one line of its row, as Scrivener 3.5.2 writes them: a space for each
 * line end, and nothing for a line break. Text of more than one line has a space after it too.
 */
function onOneLine(paragraphs: readonly BoundText[]): BoundText {
  const content = BoundText.join(paragraphs, '\n');
  const line = content.replace(LINE_ENDS, ([end]) => (end === '\n' ? ' ' : ''));
  if (line.text === content.text) {
    return line;
  }
  const spaces = line.text.length - line.text.trimEnd().length;
  const kept = spaces === 0 ? line : line.edit([lastSpaces(line.text.length, spaces)]);
  return BoundText.join([kept, ' ']);
}

/** The cut of the spaces at the end of a text. */
const lastSpaces = (length: number, spaces: number): Edit => ({
  start: length - spaces,
  end: length,
  text: '',
});

/**
 * The paragraphs of a document with each table's cells as plain paragraphs, row by row, as a table
 * reads with no conversion. A cell that continues a merged one has none, unless it is in the first
 * row under no other, where it is a cell of its own.
 *
 * @param paragraphs - The document's paragraphs.
 * @param spacingAt - The spacing of the document's paragraph at an index.
 * @returns The paragraphs, with no table among them.
 */
export const unconvertedTables = (
  paragraphs: readonly ResolvedParagraph[],
  spacingAt: (index: number) => ParagraphSpacing,
): ResolvedParagraph[] =>
  paragraphs.flatMap((paragraph, at) =>
    paragraph.row
      ? paragraph.row.flatMap((cell) =>
          continues(cell, startsTable(paragraphs[at - 1])) ? [] : cellParagraphs(cell, spacingAt),
        )
      : [paragraph],
  );

/**
 * The paragraphs of a document with a table's last row at their end as plain paragraphs, so that text
 * can go on after its last cell. A row that is all of the document stays.
 */
export function withLastRowPlain(paragraphs: readonly ResolvedParagraph[]): ResolvedParagraph[] {
  const before = paragraphs.slice(0, -1);
  const row = paragraphs.at(-1)?.row;
  if (!row || before.length === 0) {
    return [...paragraphs];
  }
  const cells = row.filter((cell) => !continues(cell, startsTable(before.at(-1))));
  return [
    ...before,
    ...cells.flatMap((cell) =>
      cell.paragraphs.map((nodes) => ({ nodes, fromCell: true as const })),
    ),
  ];
}

/** Whether the row after a paragraph is the first of its table. */
const startsTable = (before: ResolvedParagraph | undefined): boolean =>
  before?.row === undefined || before.isLastRow === true;

/** Whether a cell continues a merged one, and so holds no text of its own. */
const continues = ({ merge }: ResolvedCell, isFirstRow: boolean): boolean =>
  merge === 'rest' || (merge === 'below' && !isFirstRow);

/** The paragraphs of a cell, each one of the document's where no other document included it. */
const cellParagraphs = (
  { paragraphs, indices }: ResolvedCell,
  spacingAt: (index: number) => ParagraphSpacing,
): ResolvedParagraph[] =>
  paragraphs.map((nodes, at) => {
    const source = indices[at];
    return {
      nodes,
      fromCell: true,
      ...(source === undefined ? {} : { source, spacing: spacingAt(source) }),
    };
  });
