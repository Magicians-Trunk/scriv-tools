/**
 * The Markdown style of a folder's files: the marks and the indent of their lists, the dash row of
 * their tables, and whether the marks of a look go around code. Each file votes for the choices that write all its lists or tables as it has them, and
 * the choice with the most files wins.
 */
import type { List, Nodes, Table } from 'mdast';
import * as path from 'pathe';
import {
  DASH_WIDTHS,
  indentUnder,
  LIST_INDENTS,
  LIST_MARKS,
  NUMBER_MARKS,
  SCRIVENER_STYLE,
} from '../document/markdown-style.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { utf8Text, whyNotUtf8 } from '../project/files.ts';
import type { FileReads } from '../project/file-reads.ts';
import { nameMatcher } from '../compile/name-pattern.ts';
import { PATH_PATTERN_OPTIONS } from './classify-file-rules.ts';
import { parsedFile } from './file-tree.ts';
import { frontMatter } from './front-matter.ts';
import { holdsCode } from './look-losses.ts';
import { markdownFiles, markdownText } from './markdown-files.ts';
import { dashLine, tableLines, tableWords } from './table-style.ts';
import type { TableWords } from './table-style.ts';

/**
 * The Markdown style that the files of a folder have. It says that the marks of a look go around code
 * only where a file shows it.
 */
export type FolderStyle = Required<Omit<MarkdownStyle, 'looksAroundCode'>> &
  Pick<MarkdownStyle, 'looksAroundCode'>;

/** The lists and the tables of a file. */
interface StyledBlocks {
  body: string;
  lists: List[];
  tables: Table[];
}

/** The lists and the tables of a node, outside a quote, whose lines have a mark of their own. */
function blocksIn(node: Nodes, found: Pick<StyledBlocks, 'lists' | 'tables'>): void {
  if (node.type === 'table') {
    found.tables.push(node);
  } else if (node.type === 'list') {
    found.lists.push(node);
  }
  if ('children' in node && node.type !== 'blockquote') {
    for (const child of node.children) {
      blocksIn(child, found);
    }
  }
}

/** Whether bold, italic or struck text under a node has code in it. */
const looksHoldCode = (node: Nodes): boolean =>
  ((node.type === 'strong' || node.type === 'emphasis' || node.type === 'delete') &&
    holdsCode(node)) ||
  ('children' in node && node.children.some(looksHoldCode));

/** The mark of a list item. */
const MARK = /^(?:(?<bullet>[*+-])|\d+(?<after>[.)]))/;

/** The marks of the items of a file's lists, each with what stands after a number. */
const marksIn = ({ body, lists }: StyledBlocks) =>
  lists.flatMap(({ children }) =>
    children.map(({ position }) => {
      const [mark, bullet, after] = MARK.exec(body.slice(position!.start.offset))!;
      return { mark, bullet, after };
    }),
  );

/** How far each block after the words of an item goes in, with the mark of the item that holds it. */
const indentsIn = ({ body, lists }: StyledBlocks) =>
  lists.flatMap(({ children }) =>
    children.flatMap(({ children: held, position }) =>
      held
        .filter((inner, at) => at > 0 || inner.type === 'list')
        .map((inner) => ({
          mark: MARK.exec(body.slice(position!.start.offset))![0],
          by: inner.position!.start.column - position!.start.column,
        })),
    ),
  );

/** A choice of a setting, with the places of a file that it writes as they are. */
type Fit<Choice> = readonly [choice: Choice, fits: number];

/** The votes for each choice of one setting. */
class Votes<Choice> {
  private readonly counts = new Map<string, { choice: Choice; files: number; places: number }>();

  /** Takes the votes of a file: the choices, those before the others first, and how many places there are. */
  take(fits: readonly Fit<Choice>[], places: number): void {
    for (const [choice, count] of fits) {
      const key = JSON.stringify(choice);
      const held = this.counts.get(key) ?? { choice, files: 0, places: 0 };
      held.files += count === places ? 1 : 0;
      held.places += count;
      this.counts.set(key, held);
    }
  }

  /** The choice of the most files, then of the most places. None where nothing fits any choice. */
  won(): Choice | undefined {
    return [...this.counts.values()]
      .filter(({ places }) => places > 0)
      .toSorted((a, b) => b.files - a.files || b.places - a.places)[0]?.choice;
  }
}

/** The settings of the dash row. */
type DashStyle = Required<Pick<MarkdownStyle, 'tableDashes' | 'leftColons' | 'dashSpaces'>>;

/** The dashes of the first cell of a dash row that has some. */
const DASHES = /-+/;

/** Each style that can write a dash row, the ones that Scrivener writes first. */
function dashStyles(dashRow: string): DashStyle[] {
  const count = DASHES.exec(dashRow)![0].length;
  return [count, ...DASH_WIDTHS].flatMap((tableDashes) =>
    [true, false].flatMap((leftColons) =>
      [true, false].map((dashSpaces) => ({ tableDashes, leftColons, dashSpaces })),
    ),
  );
}

/** How many lines of a table a dash row's style keeps, which has to keep the dash row itself. */
const keptLines = (source: readonly string[], words: TableWords, style: DashStyle): number =>
  dashLine(words, style) === source[words.dashes]
    ? tableLines(words, style).filter((line, at) => line === source[at]).length
    : 0;

/** What reads the style of a folder, one file after another. */
class StyleReader {
  private readonly bullets = new Votes<(typeof LIST_MARKS)[number]>();
  private readonly numbers = new Votes<(typeof NUMBER_MARKS)[number]>();
  private readonly indents = new Votes<(typeof LIST_INDENTS)[number]>();
  private readonly dashes = new Votes<DashStyle>();
  private isAroundCode = false;

  /** Reads one file. */
  read(name: string, text: string): void {
    const body = text.slice(frontMatter(text).end);
    const file: StyledBlocks = { body, lists: [], tables: [] };
    const tree = parsedFile(name, body);
    blocksIn(tree, file);
    this.isAroundCode ||= looksHoldCode(tree);
    const marks = marksIn(file);
    const bullets = marks.filter(({ bullet }) => bullet !== undefined);
    this.bullets.take(
      LIST_MARKS.map((mark) => [mark, bullets.filter(({ bullet }) => bullet === mark).length]),
      bullets.length,
    );
    const numbers = marks.filter(({ after }) => after !== undefined);
    this.numbers.take(
      NUMBER_MARKS.map((mark) => [mark, numbers.filter(({ after }) => after === mark).length]),
      numbers.length,
    );
    const indents = indentsIn(file);
    this.indents.take(
      LIST_INDENTS.map((listIndent) => [
        listIndent,
        indents.filter(({ mark, by }) => indentUnder({ listIndent }, mark) === by).length,
      ]),
      indents.length,
    );
    this.readTables(file);
  }

  /**
   * The style that the most files have. A setting that no file shows is as Scrivener writes it. Each
   * numbered list has its own number, and an empty line stands after each table, as in every file.
   */
  style(): FolderStyle {
    const listMark = this.bullets.won();
    const numberMark = this.numbers.won();
    const listIndent = this.indents.won();
    const { looksAroundCode: _, ...usual } = SCRIVENER_STYLE;
    return {
      ...usual,
      listNumbers: 'own',
      tablesApart: true,
      ...(listMark === undefined ? {} : { listMark }),
      ...(numberMark === undefined ? {} : { numberMark }),
      ...(listIndent === undefined ? {} : { listIndent }),
      ...this.dashes.won(),
      ...(this.isAroundCode ? { looksAroundCode: true } : {}),
    };
  }

  /** Reads the tables. A style that writes the dash row of a table is one of that table's own. */
  private readTables({ body, tables }: StyledBlocks): void {
    const fits = new Map<string, [style: DashStyle, kept: number]>();
    for (const table of tables) {
      const { start, end } = table.position!;
      const source = body.slice(start.offset, end.offset).split('\n');
      const words = tableWords(body, table);
      for (const style of dashStyles(source[words.dashes]!)) {
        const key = JSON.stringify(style);
        const [, kept] = fits.get(key) ?? [style, 0];
        fits.set(key, [style, kept + keptLines(source, words, style)]);
      }
    }
    const lines = tables.reduce((sum, { children }) => sum + children.length + 1, 0);
    this.dashes.take([...fits.values()], lines);
  }
}

/**
 * The Markdown style that the most files of a folder have, or of one file.
 *
 * @param reads - Where the files are.
 * @param source - The folder, or one Markdown or MDX file.
 * @param ignore - The patterns of the files to pass over, by their paths from the folder.
 * @returns Each setting of the style. One that no file shows is as Scrivener writes it. Whether the
 *   marks of a look go around code is there only where a file shows it.
 * @throws Error When the read of a file fails, as the files give it.
 */
export async function folderStyle(
  reads: FileReads,
  source: string,
  ignore: readonly string[] = [],
): Promise<FolderStyle> {
  const reader = new StyleReader();
  const isIgnored = nameMatcher(ignore, PATH_PATTERN_OPTIONS);
  for (const file of await markdownFiles(reads, source)) {
    if (isIgnored(path.relative(source, file))) {
      continue;
    }
    const bytes = await reads.readFile(file);
    if (whyNotUtf8(bytes) === undefined) {
      reader.read(file, markdownText(utf8Text(bytes).text));
    }
  }
  return reader.style();
}
