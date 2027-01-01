/** The tables of a project's texts, as their RTF holds them, and those of a Markdown file. */
import type { Nodes } from 'mdast';
import { plainText } from '../src/compare/text-compare.ts';
import type { DocumentText } from '../src/document/document.ts';
import { readParagraphs } from '../src/edit/edit-pieces.ts';
import { markdownTree } from '../src/markdown/markdown-tree.ts';
import { indexBinder } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { same } from '../src/rtf/rich-text.ts';
import type { Alignment } from '../src/rtf/rich-text.ts';
import { modelOf } from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';

/** A table cell: its words, without its footnotes, and how its lines line up. */
interface ShownCell {
  words: string;
  alignment: Alignment;
}

/** A table, in rows of cells. */
type ShownTable = ShownCell[][];

/** A text's paragraph that no table of Scrivener has where it is, as an error. */
const broken = (at: number, why: string) => new Error(`Paragraph ${at} of the text ${why}.`);

/**
 * The tables of a text. Each must be a table as Scrivener writes one: a row's layout stands on its
 * first paragraph and names each cell of the row, each paragraph of it says that it is in a table,
 * and the row's last cell ends the row.
 */
function tablesIn(project: Project, document: DocumentText): ShownTable[] {
  const words = readParagraphs(project, document).map(({ text }) =>
    plainText(text.filter(({ note }) => note === undefined)),
  );
  const tables: ShownTable[] = [];
  let row: ShownCell[] = [];
  let cells = 0;
  let inTable = false;
  for (const [at, paragraph] of document.paragraphs.entries()) {
    const { format, end } = paragraph;
    if (format.table?.inTable !== true) {
      if (end.kind === 'cell' || end.kind === 'row' || row.length > 0) {
        throw broken(at, 'stands in a table and does not say so');
      }
      inTable = false;
      continue;
    }
    if (row.length === 0) {
      if (paragraph.row === undefined) {
        throw broken(at, 'starts a row with no layout');
      }
      cells = paragraph.row.cells.length;
    }
    if (end.kind !== 'cell' && end.kind !== 'row') {
      throw broken(at, 'ends no cell');
    }
    row.push({ words: words[at]!, alignment: format.alignment ?? 'left' });
    if (end.kind === 'row') {
      if (row.length !== cells) {
        throw broken(at, `ends a row of ${row.length} cells whose layout has ${cells}`);
      }
      if (inTable) {
        tables.at(-1)!.push(row);
      } else {
        tables.push([row]);
      }
      inTable = true;
      row = [];
    }
  }
  return tables;
}

/** The tables of each text of a project, in binder order, each cell of one paragraph. */
export async function projectTables(project: Blank): Promise<ShownTable[]> {
  const { project: read, documents } = await modelOf(project, 'GitHub');
  const ids = [...indexBinder(read.binder).byId.keys()];
  const texts = await Promise.all(ids.map((id) => documents.promises.text(id)));
  return texts.flatMap((text) => tablesIn(read, text));
}

/** A cell's words, without its footnotes. A bar in code keeps the backslash that the file has. */
const wordsIn = (node: Nodes): string =>
  (node.type === 'inlineCode' ? node.value.replaceAll('|', String.raw`\|`) : '') +
  ('value' in node && node.type !== 'inlineCode' ? node.value : '') +
  ('children' in node ? node.children.map(wordsIn).join('') : '');

/** The tables of a Markdown file, where a cell that a row lacks is an empty one. */
export const fileTables = (markdown: string): ShownTable[] =>
  // The project holds the text as typed, so an escape keeps its backslash.
  markdownTree(markdown, true).children.flatMap((node) =>
    node.type === 'table'
      ? [
          node.children.map(({ children }) =>
            node.align!.map((side, column) => ({
              words: children[column] ? wordsIn(children[column]) : '',
              alignment: side ?? 'left',
            })),
          ),
        ]
      : [],
  );

/** Whether a table's rows are the first rows of another. */
const starts = (table: ShownTable, other: ShownTable) => same(table, other.slice(0, table.length));

/**
 * Whether the tables of a project are tables of a file, in the file's order, and those that came
 * are among them. A file can hold a table that the project has as raw markup. Markdown also reads
 * the lines right under a table as rows of it, and the project has them as paragraphs.
 */
export function holdsTables(
  tables: readonly ShownTable[],
  file: readonly ShownTable[],
  came: readonly ShownTable[],
): boolean {
  let at = 0;
  for (const table of tables) {
    while (at < file.length && !starts(table, file[at]!)) {
      at += 1;
    }
    at += 1;
  }
  return at <= file.length && came.every((table) => tables.some((each) => same(each, table)));
}
