import { memoryFiles } from '../src/project/memory-files.ts';
import type { BinderItem } from '../src/binder/binder-item.ts';
import { plainDocument, readDocumentText } from '../src/document/document.ts';
import type { DocumentText } from '../src/document/document.ts';
import { escapeText } from '../src/rtf/rtf-text.ts';
import { rtfDocument } from './rtf-builder.ts';
import type { CompileFormat, FormatStyle } from '../src/compile/compile-format.ts';
import { escapeTyped } from '../src/document/escape-markdown.ts';
import { renderText } from '../src/document/document-text.ts';
import { readPlaceholders } from '../src/compile/placeholder-syntax.ts';
import type { TextInput, TextLayout, TextOptions } from '../src/document/document-text.ts';

const style = (overrides: Partial<FormatStyle> = {}): FormatStyle => ({
  prefix: '',
  suffix: '',
  paraPrefix: '',
  deleteText: false,
  paragraphOnly: false,
  rawMarkup: false,
  ...overrides,
});

const format: CompileFormat = {
  name: 'Test',
  id: 'TEST',
  file: 'test.scrformat',
  fileType: 'mmd',
  layouts: new Map(),
  folderSeparators: { before: '\n', between: '\n' },
  textSeparators: { before: '\n', between: '\n' },
  styles: new Map([
    ['Heading', style({ prefix: '# ' })],
    ['Code Block', style({ prefix: '```', suffix: '```' })],
    ['Quote', style()],
    ['Marked', style({ paraPrefix: '| ' })],
    ['Code Span', style()],
    ['Mark', style({ prefix: '{==', suffix: '==}' })],
    ['Caption', style()],
    ['Gone', style({ deleteText: true })],
    ['Callout', style({ prefix: '<', suffix: '>', paragraphOnly: true })],
    ['Enumerated', style({ prefix: '[list]', paraPrefix: '- ' })],
    ['Leveled', style({ headerLevel: 2 })],
    ['Raw', style({ headerLevel: 2, rawMarkup: true })],
    ['Markup', style({ rawMarkup: true })],
  ]),
  blockQuoteStyle: 'Quote',
  codeBlockStyle: 'Code Block',
  codeSpanStyle: 'Code Span',
  titleLinksSuffixMarkers: { open: '', close: '' },
  captionStyle: 'Caption',
  annotationPrefix: '{>>',
  annotationSuffix: '<<}',
  commentFormat: readPlaceholders('<$lnk> (<$cmt>)'),
  removeSmartPunctuation: false,
  paragraphSpacing: false,
  updateTitleLinks: false,
  titleLinksPrefixOnly: false,
  titleLinksExcludeSuffix: false,
  placeholderTitles: false,
  plainPlaceholderTitles: false,
  documentSuffix: '',
  usePandocSyntax: false,
  metadata: [],
  replacements: [],
  addClosingHashes: false,
  notesBeforeText: false,
  includeSubtitles: false,
};

const STYLE_NAMES = [
  'Heading',
  'Code Block',
  'Quote',
  'Marked',
  'Code Span',
  'Mark',
  'Unknown',
  'Caption',
  'Gone',
  'Callout',
  'Enumerated',
  'Leveled',
  'Raw',
  'Markup',
];

const options: TextOptions = {
  convertLists: true,
  convertLinks: false,
  removeAnnotations: true,
  removeComments: true,
  removeFootnotes: true,
  deleteStruckThrough: false,
};

/** RTF as written, set apart from text, which the helpers escape. */
export interface Rtf {
  rtf: string;
}

const rtfOf = (part: string | Rtf) => (typeof part === 'string' ? escapeText(part) : part.rtf);

/** A paragraph's content, text and RTF together. */
export const inlines = (...parts: (string | Rtf)[]): Rtf => ({ rtf: parts.map(rtfOf).join('') });

/** A link to `target` that reads `text`. */
export const link = (target: string, text: string): Rtf => ({
  rtf: `{\\field{\\*\\fldinst{HYPERLINK "${target}"}}{\\fldrslt ${escapeText(text)}}}`,
});

/** A paragraph of the document: its RTF, and whether it is a table row, which ends itself. */
type Paragraph = string | Rtf | { row: string };

/**
 * The paragraphs as one document's RTF, each starting its formatting over, after `\uc0`, as
 * `escapeText` writes for.
 */
export function body(paragraphs: Paragraph[]): string {
  return (
    '\\uc0 ' +
    paragraphs
      .map((paragraph, index) => {
        if (typeof paragraph === 'object' && 'row' in paragraph) {
          return paragraph.row;
        }
        // Every paragraph but the document's last ends with its mark, before a table too.
        const ends = index === paragraphs.length - 1 ? '' : '\\\n';
        return `\\pard ${rtfOf(paragraph)}${ends}`;
      })
      .join('')
  );
}

/** A document read as the project reads one, from its RTF, its styles listed by name. */
export const documentOf = (source: string): DocumentText =>
  readDocumentText(source, STYLE_NAMES, [
    {
      id: 'C1',
      collapsed: false,
      color: [1, 1, 1],
      text: readDocumentText(rtfDocument('a comment')),
    },
  ]);

/** The paragraphs of each document the tests include, by binder ID. By default, two of them. */
export type Included = Record<string, Paragraph[]>;

/** A binder item a document link can include. */
const linkable = (id: string, title?: string): BinderItem => ({
  id,
  type: 'Text',
  created: '',
  modified: '',
  keywords: [],
  bookmarks: [],
  children: [],
  ...(title === undefined ? {} : { title }),
});

/**
 * A compile of the test documents: styles named as the documents number them, no linked image
 * there, and each included document read from its paragraphs.
 */
export function inputFor(overrides: Partial<TextOptions>, included: Included): TextInput {
  const items = ['C', 'D', 'E', 'N', 'T'].map((id) => linkable(id));
  const named = linkable('NAMED', 'Named');
  return {
    project: {
      dir: '/nowhere/Test.scriv',
      files: memoryFiles(),
      styles: STYLE_NAMES.map((name) => ({
        id: name,
        name,
        type: 'Para+Char',
        format: plainDocument(''),
      })),
    },
    format,
    settings: { text: { ...options, ...overrides } },
    documents: {
      promises: {
        async text(id) {
          const paragraphs = id === 'NAMED' ? ['named text'] : included[id];
          if (paragraphs?.length === 0) {
            return documentOf('');
          }
          return documentOf(
            rtfDocument(body(paragraphs ?? [`included ${id}`, bullet('and more')])),
          );
        },
      },
    },
    index: {
      byId: new Map([...items, named].map((item) => [item.id, item])),
      byTitle: new Map([['Named', named]]),
    },
  };
}

/**
 * A document's compiled text, each footnote marker written with its number and text, as
 * `[^1:text]`.
 */
export const render = (
  paragraphs: Paragraph[],
  overrides: Partial<TextOptions> = {},
  layout: TextLayout = {},
  included: Included = {},
) => renderDocument(documentOf(rtfDocument(body(paragraphs))), overrides, layout, included);

/** `render` for a document already read. Gives its compiled text, escaped, footnotes written in. */
export async function renderDocument(
  document: DocumentText,
  overrides: Partial<TextOptions> = {},
  layout: TextLayout = {},
  included: Included = {},
) {
  const { text, notes } = await renderText(document, inputFor(overrides, included), layout);
  return (text && escapeTyped(text))?.text.replaceAll(/\[\^cf(\d+)\]/g, (_, number: string) => {
    return `[^${number}:${escapeTyped(notes[Number(number) - 1]!.text).text}]`;
  });
}

/**
 * A list item, in the builder's list table: drawn bullets in its bulleted list (1), anything
 * else in its numbered one (2).
 */
export function bullet(text: string, marker = '•', level = 0): Rtf {
  const list = ['•', '◦'].includes(marker) ? 1 : 2;
  return {
    rtf: `\\ls${list}\\ilvl${level} {\\listtext\t${escapeText(marker)}\t}${escapeText(text)}`,
  };
}

/** A table cell: its paragraphs, alignment and merge. */
export interface Cell {
  paragraphs: (string | Rtf)[];
  alignment?: 'left' | 'center' | 'right' | 'justified';
  merge?: 'first' | 'rest' | 'top' | 'below';
}

/** A table cell that holds `text`, a paragraph per line, with these overrides. */
export const cell = (text: string, overrides: Partial<Cell> = {}): Cell => ({
  paragraphs: text.split('\n'),
  ...overrides,
});

const MERGES = { first: 'clmgf', rest: 'clmrg', top: 'clvmgf', below: 'clvmrg' } as const;

const ALIGNMENTS = { left: '', center: '\\qc', right: '\\qr', justified: '\\qj' } as const;

/** A cell's paragraphs as macOS writes them in a table. */
function cellRtf({ paragraphs, alignment = 'left' }: Cell) {
  return paragraphs
    .map((paragraph, index) => {
      const last = index === paragraphs.length - 1;
      const align = last ? ALIGNMENTS[alignment] : '';
      return `\\pard\\intbl\\itap1${align} ${rtfOf(paragraph)}${last ? '\\cell ' : '\\\n'}`;
    })
    .join('');
}

/**
 * A table row as macOS writes one: its layout, each cell's edge and merge, then each cell's
 * paragraphs, the last ending the cell, the last cell's the row.
 */
export const row = (...cells: Cell[]): { row: string } => rowRtf(cells, '');

/**
 * A cell with a table of one row inside, after a paragraph of its own.
 */
export const nestedCell = (text: string, inner: readonly string[]): Cell => ({
  paragraphs: [
    text,
    {
      rtf: `${inner.map((each) => `\\pard\\intbl\\itap2 ${each}\\nestcell `).join('')}\\nestrow \\pard\\intbl\\itap1 `,
    },
  ],
});

/** The last row of a table, which another table can follow. */
export const lastRow = (...cells: Cell[]): { row: string } => rowRtf(cells, '\\lastrow');

/** The RTF of a table's row, with the word that comes before its end. */
function rowRtf(cells: Cell[], end: string): { row: string } {
  const layout = cells
    .map(({ merge }, index) => `${merge ? `\\${MERGES[merge]}` : ''}\\cellx${(index + 1) * 1000}`)
    .join('');
  const content = cells.map(cellRtf);
  return { row: `\\itap1\\trowd ${layout}\n${content.join('')}${end}\\row\n` };
}
