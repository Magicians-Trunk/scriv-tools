/**
 * How a compile writes the marks of lists, the dash row of tables, and the marks of bold, italics and
 * struck text beside code. Scrivener has no settings for them, so a project holds none. A compile takes them as an option, and each one left out is as
 * Scrivener writes it.
 */
import stringWidth from 'string-width';
import { z } from 'zod';
import type { Alignment } from '../rtf/rich-text.ts';

/** The mark of a bulleted item. */
export const LIST_MARKS = ['*', '-', '+'] as const;

/** What stands after the number of a numbered item. */
export const NUMBER_MARKS = ['.', ')'] as const;

/** How far each level of a list goes in: as wide as the mark of the item above it, or a count of spaces. */
export const LIST_INDENTS = ['marker', '2', '3', '4'] as const;

/** What number the compile gives the first item of a numbered list, or of its part after a block. */
export const LIST_NUMBERS = ['one', 'own'] as const;

/** What sets the width of a dash row, besides a count of dashes. */
export const DASH_WIDTHS = ['heading', 'columns'] as const;

/** The marks that a bulleted item can take. */
export type ListMarks = {
  /** A star. */
  '*': '*';
  /** A hyphen. */
  '-': '-';
  /** A plus sign. */
  '+': '+';
};

/** What can stand after the number of a numbered item. */
export type NumberMarks = {
  /** A full stop, as in `1.`. */
  '.': '.';
  /** A closing parenthesis, as in `1)`. */
  ')': ')';
};

/** How far each level of a list can go in. */
export type ListIndents = {
  /** As wide as the mark of the item above it. */
  marker: 'marker';
  /** Two spaces, or as far as the mark of the item above it where that is wider. */
  '2': '2';
  /** Three spaces, or as far as the mark of the item above it where that is wider. */
  '3': '3';
  /** Four spaces, whatever the mark. */
  '4': '4';
};

/** What number the compile can give the first item of a numbered list. */
export type ListNumbers = {
  /** One, also for the part of a list after a block. */
  one: 'one';
  /** The number that the list starts at, as the editor shows it. */
  own: 'own';
};

/** What can set the width of a dash row, besides a count of dashes. */
export type DashWidths = {
  /** Each cell is as wide as its heading. */
  heading: 'heading';
  /** Each cell is as wide as its column, and every other cell is padded to that width. */
  columns: 'columns';
};

/** The schema of the mark of a bulleted item. */
const listMarkSchema: z.ZodEnum<ListMarks> = z.enum(LIST_MARKS);

/** The schema of what stands after the number of a numbered item. */
const numberMarkSchema: z.ZodEnum<NumberMarks> = z.enum(NUMBER_MARKS);

/** The schema of how far each level of a list goes in. */
const listIndentSchema: z.ZodEnum<ListIndents> = z.enum(LIST_INDENTS);

/** The schema of what number a numbered list starts at. */
const listNumbersSchema: z.ZodEnum<ListNumbers> = z.enum(LIST_NUMBERS);

/** The schema of what sets the width of a dash row. */
const dashWidthSchema: z.ZodEnum<DashWidths> = z.enum(DASH_WIDTHS);

/** The schema of a Markdown style. Each setting left out is as Scrivener writes it. */
export const markdownStyleSchema = z.strictObject({
  /** The mark of a bulleted item: a star by default. */
  listMark: listMarkSchema.optional(),
  /** What stands after the number of a numbered item: a full stop by default. */
  numberMark: numberMarkSchema.optional(),
  /**
   * How far each level of a list goes in. Left out, a level goes in by four spaces, and an inner item in
   * a list style does not go in, as Scrivener writes it. Each value also keeps the level of such an
   * item. `4` is four spaces. `marker` is as wide as the mark
   * of the item above it. `2` and `3` go in as far as that mark where it is wider, since the item
   * would else leave the list above it. A block in a list item goes in as far as an item under it.
   */
  listIndent: listIndentSchema.optional(),
  /**
   * What number a numbered list starts at: `one` by default, also for the part of a list after a block.
   * `own` is the number that the list starts at in the project, as the editor shows it. A list inside
   * another starts again under each item.
   */
  listNumbers: listNumbersSchema.optional(),
  /**
   * The dashes of each cell of a dash row: a count, five by default. `heading` makes each cell as wide
   * as its heading. `columns` makes each as wide as its column, and pads every cell to that width.
   */
  tableDashes: z.union([z.int().positive(), dashWidthSchema]).optional(),
  /** Whether the dash row has a colon for a column on the left, as it has by default. */
  leftColons: z.boolean().optional(),
  /** Whether a space stands on each side of the dashes, as it does by default. */
  dashSpaces: z.boolean().optional(),
  /**
   * Whether the marks of bold, italics and struck text go around code in that look too, as in
   * `**the \`x\` flag**`. By default the marks close before code and open again after it.
   */
  looksAroundCode: z.boolean().optional(),
  /**
   * Whether a single return after a section that ends in a table is an empty line. By default it is two
   * spaces at the end of the table's last row and a line break, as after any other text, so a reader of
   * Markdown takes the text of the next section as a row of the table.
   */
  tablesApart: z.boolean().optional(),
});

/** How a compile writes the marks of lists and the dash row of tables. See `markdownStyleSchema`. */
export type MarkdownStyle = z.infer<typeof markdownStyleSchema>;

/** The Markdown style of Scrivener's own output, with each setting named. */
export const SCRIVENER_STYLE = {
  /** A star marks a bulleted item. */
  listMark: '*',
  /** A full stop follows the number of a numbered item. */
  numberMark: '.',
  /** Each level of a list goes in by four spaces. */
  listIndent: '4',
  /** Each numbered list starts at one. */
  listNumbers: 'one',
  /** Each cell of a dash row has five dashes. */
  tableDashes: 5,
  /** The dash row has a colon for a column on the left. */
  leftColons: true,
  /** A space stands on each side of the dashes. */
  dashSpaces: true,
  /** The marks of a look go around no code. */
  looksAroundCode: false,
  /** A single return after a table is two spaces and a line break. */
  tablesApart: false,
} as const satisfies Required<MarkdownStyle>;

/** The mark of a list item, without the space after it. */
export const itemMark = (style: MarkdownStyle, number: number | undefined): string =>
  number === undefined
    ? (style.listMark ?? SCRIVENER_STYLE.listMark)
    : `${number}${style.numberMark ?? SCRIVENER_STYLE.numberMark}`;

/** Whether each level of a list goes in by the same columns, as Scrivener writes it, whatever its marks. */
export const isEvenIndent = ({ listIndent = SCRIVENER_STYLE.listIndent }: MarkdownStyle): boolean =>
  listIndent === SCRIVENER_STYLE.listIndent;

/** How many spaces an item goes in under one whose mark is `mark`. */
export function indentUnder({ listIndent }: MarkdownStyle, mark: string): number {
  const width = mark.length + 1;
  switch (listIndent) {
    case undefined:
    case SCRIVENER_STYLE.listIndent:
      return Number(SCRIVENER_STYLE.listIndent);
    case 'marker':
      return width;
    default:
      return Math.max(Number(listIndent), width);
  }
}

/** The cell of a dash row, between its bars. For a width that a column gives, `width` is that of its text. */
export function dashCell(style: MarkdownStyle, alignment: Alignment, width?: number): string {
  const { leftColons, dashSpaces, tableDashes } = { ...SCRIVENER_STYLE, ...style };
  const open = alignment === 'center' || (alignment === 'left' && leftColons) ? ':' : '';
  const close = alignment === 'center' || alignment === 'right' ? ':' : '';
  const beside = dashSpaces ? ' ' : '';
  const room = (width ?? 0) + 2 - 2 * beside.length - open.length - close.length;
  const count =
    width !== undefined
      ? Math.max(room, 1)
      : typeof tableDashes === 'number'
        ? tableDashes
        : SCRIVENER_STYLE.tableDashes;
  return `${beside}${open}${'-'.repeat(count)}${close}${beside}`;
}

/** Whether a style takes the width of a dash row from the text of its table. */
export const isMeasured = ({ tableDashes }: MarkdownStyle): boolean =>
  typeof tableDashes === 'string';

/** A row's cells, or the one of dashes, each between two bars. */
export interface CellText {
  /** The row, from 0, or `dashes`. */
  row: number | 'dashes';
  column: number;
  alignment: Alignment;
  /** What stands between the bars, with a space on each side of its words. */
  text: string;
}

/** The narrowest that a column of its own width goes, so that each kind of dash row fits it. */
const LEAST_WIDTH = 3;

/** The words of a cell, without the space on each side. */
const wordsOf = ({ text }: CellText): string => text.slice(1, -1);

/** Text with spaces up to a width, on the side that its alignment leaves. */
function padded(text: string, alignment: Alignment, width: number): string {
  const spaces = Math.max(width - stringWidth(text), 0);
  const before =
    alignment === 'right' ? spaces : alignment === 'center' ? Math.floor(spaces / 2) : 0;
  return `${' '.repeat(before)}${text}${' '.repeat(spaces - before)}`;
}

/** How wide each column of a table is on a screen, by its number. */
export interface ColumnWidths {
  /** The width of its heading. */
  headings: ReadonlyMap<number, number>;
  /** The width of its widest cell. */
  widths: ReadonlyMap<number, number>;
}

/**
 * How wide each column of a table is. A Chinese, Japanese or Korean character and an emoji take two
 * places, and a mark that joins the character before it takes none.
 */
export function columnWidths(cells: readonly CellText[]): ColumnWidths {
  const headings = new Map<number, number>();
  const widths = new Map<number, number>();
  for (const cell of cells) {
    if (cell.row !== 'dashes') {
      const width = stringWidth(wordsOf(cell));
      headings.set(cell.column, headings.get(cell.column) ?? width);
      widths.set(cell.column, Math.max(widths.get(cell.column) ?? LEAST_WIDTH, width));
    }
  }
  return { headings, widths };
}

/** The cells of one table whose dash row takes its width from the text, each as that style writes it. */
export function measuredCells(
  style: MarkdownStyle,
  cells: readonly CellText[],
  { headings, widths }: ColumnWidths = columnWidths(cells),
): string[] {
  const isColumns = style.tableDashes === 'columns';
  return cells.map((cell) => {
    const { row, column, alignment, text } = cell;
    if (row === 'dashes') {
      return dashCell(style, alignment, (isColumns ? widths : headings).get(column));
    }
    return isColumns ? ` ${padded(wordsOf(cell), alignment, widths.get(column)!)} ` : text;
  });
}
