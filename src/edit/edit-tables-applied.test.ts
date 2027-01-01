import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, STYLES } from '../../test/fixture.ts';
import { listItem, PARA, PLAIN, table } from '../../test/rtf-builder.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { cell } from '../../test/table-edits.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { readParagraphs } from './edit-pieces.ts';
import { paragraphEdits } from './paragraph-edits.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { tableRefusal } from './table-shape.ts';
import type { TableShape } from './table-shape.ts';
import type { DocumentEdit } from './editable.ts';
import { applyEdits } from './editable.ts';

/** What a node writes: its text, or its marker as Scrivener writes it. */
const written = (node: MarkupNode) => ('source' in node ? node.source : markupText([node]));

/** What each paragraph of item A writes once edits go in, with its marker before it. */
async function writtenAfter(text: string, edits: DocumentEdit[]) {
  const { dir, files } = fixtureFiles({
    items: [{ id: 'A', title: 'A', text, styles: [STYLES.blockQuote] }],
  });
  const model = await readModel(await openInMemory(dir, files));
  const made = await applyEdits(
    model.project,
    model.documents.promises,
    edits.map((edit) => ({ item: 'A', edit })),
  );
  return made
    .get('A')!
    .content.paragraphs.map(
      ({ marker = [], content }) =>
        `${marker.map((run) => run.text.trim()).join('')}${content.map(written).join('')}`,
    );
}

/** A quote as Scrivener writes one that ends in its own paragraph. */
const QUOTE = '<$Scr_Ps::0>quote<!$Scr_Ps::0>';

/** A numbered list item that a cell holds, with the number that it shows. */
const heldItem = (marker: string, text: string) => ({
  text: listItem(2, 0, marker, text).slice(0, -PARA.length),
});

/** A numbered list item that goes in a cell. */
const item = (text: string) => ({ text, list: { ordered: true, level: 0 } });

describe('a table edit in a document with text after the table', () => {
  it('leaves that text out of a style that a cell goes on with', async () => {
    const quote = { text: 'more', style: 'Block Quote' };
    const edit: DocumentEdit = { kind: 'table', first: 0, count: 2, rows: [[[0, quote], [1]]] };
    const text = `${table([[{ text: QUOTE }, { text: 'b' }]])}${PLAIN}After.`;
    expect(await writtenAfter(text, [edit])).toEqual([
      '<$Scr_Ps::0>quote',
      'more<!$Scr_Ps::0>',
      'b',
      'After.',
    ]);
  });
});

describe('numbered items in the cells of a table', () => {
  it('start from 1 in each cell that they are new in', async () => {
    const edit: DocumentEdit = {
      kind: 'table',
      first: 0,
      count: 2,
      rows: [
        [
          [0, item('one'), item('two')],
          [1, item('one')],
        ],
        [[item('one')], []],
      ],
    };
    const text = `${table([[{ text: 'a' }, { text: 'b' }]])}${PLAIN}After.`;
    expect(await writtenAfter(text, [edit])).toEqual([
      'a',
      '1.one',
      '2.two',
      'b',
      '1.one',
      '1.one',
      '',
      'After.',
    ]);
  });

  it('start from 1 in the first cell under a list, and in the list under the table', async () => {
    const edit: DocumentEdit = { kind: 'table', first: 1, count: 1, rows: [[[item('cell')]]] };
    const text = `${listItem(2, 0, '1.', 'above')}${table([[{ text: 'a' }]])}${PLAIN}After.`;
    const under: DocumentEdit = { kind: 'insert', at: 2, paragraphs: [item('under')] };
    expect(await writtenAfter(text, [edit, under])).toEqual([
      '1.above',
      '1.cell',
      '1.under',
      'After.',
    ]);
  });

  it('keep the numbers that no edit is about', async () => {
    const held = table([
      [heldItem('1.', 'a'), heldItem('1.', 'b')],
      [heldItem('4.', 'c'), { text: 'd' }],
    ]);
    const rows = [
      [[0], [1]],
      [[2], [3]],
      [[item('new')], []],
    ];
    const edits: DocumentEdit[] = [
      { kind: 'table', first: 0, count: 4, rows },
      { kind: 'replace', paragraph: 4, start: 0, end: 5, text: 'Later' },
    ];
    expect(await writtenAfter(`${held}${PLAIN}After.`, edits)).toEqual([
      '1.a',
      '1.b',
      '4.c',
      'd',
      '1.new',
      '',
      'Later.',
    ]);
  });
});

describe('why a table with merged cells refuses a shape', () => {
  /** A table of three rows of two cells, whose first row merges. */
  const HELD = [
    { cells: [[0], [1]], isMerged: true, holdsTable: false },
    { cells: [[2], [3]], isMerged: false, holdsTable: false },
    { cells: [[4], [5]], isMerged: false, holdsTable: false },
  ];
  const [A, B, C]: TableShape = [
    [[0], [1]],
    [[2], [3]],
    [[4], [5]],
  ];

  it('is there for each command that changes its rows or columns', () => {
    const shapes: TableShape[] = [
      [[], A!, B!, C!],
      [A!, B!, [], C!],
      [A!, C!, B!],
      [A!, B!, C!].map((row) => [...row, []]),
      [A!, B!, C!].map(([, second]) => [second!]),
      [A!, B!, C!].map((row) => row.toReversed()),
    ];
    expect(shapes.map((shape) => tableRefusal(HELD, shape)).every(Boolean)).toBe(true);
  });

  it('is not there for a new row at its end, or where no cell merges', () => {
    expect(tableRefusal(HELD, [A!, B!, C!, []])).toBeUndefined();
    const plain = HELD.map((row) => ({ ...row, isMerged: false }));
    expect(tableRefusal(plain, [B!, A!])).toBeUndefined();
  });
});

describe('a table with merged cells, edited and put back', () => {
  /** The table that Scrivener 3.5.2 saved, with a text under it. */
  const EDITS = heldFixture('sitting-table-edits');
  const MERGED = path.join(EDITS.dir, 'Files', 'Data', 'merged-cells-before', 'content.rtf');

  /** Item A before a change, after it, and once it is undone, with a save after each. */
  async function thereAndBack(change: (paragraphs: WrittenParagraph[]) => WrittenParagraph[]) {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'a' }] });
    const file = path.join(dir, 'Files', 'Data', 'A', 'content.rtf');
    await files.promises.writeFile(file, EDITS.held().all().get(MERGED)!);
    const bytes = () => new TextDecoder('latin1').decode(files.all().get(file));
    const read = async () => {
      const { project, documents } = await readModel(await openInMemory(dir, files));
      const document = await documents.promises.text('A');
      return { project, documents, was: readParagraphs(project, document, { layouts: true }) };
    };
    const save = async (after: WrittenParagraph[]) => {
      const { project, documents, was } = await read();
      const edits = paragraphEdits('A', was, after);
      await saveProject(project, {
        documents: await applyEdits(project, documents.promises, edits),
      });
      return { bytes: bytes(), paragraphs: (await read()).was };
    };
    const { was } = await read();
    const before = { bytes: bytes(), paragraphs: was };
    return { before, between: await save(change(was)), back: await save(was) };
  }

  it('gives back its RTF when a new last row goes again, but for the line breaks between rows', async () => {
    const { before, between, back } = await thereAndBack((paragraphs) => [
      ...paragraphs.slice(0, -1),
      cell('new', 3, 0, 0),
      cell('row', 3, 1, 0),
      paragraphs.at(-1)!,
    ]);
    expect(between.bytes).toContain('new');
    const joined = ({ bytes }: typeof back) => bytes.replaceAll('\n', '');
    expect(joined(back)).toBe(joined(before));
  });

  it('gives back its merged cells when the whole table goes and comes back', async () => {
    const { before, between, back } = await thereAndBack((paragraphs) =>
      paragraphs.map(({ text }) => ({ text })),
    );
    expect(between.bytes).not.toContain('trowd');
    expect(back.paragraphs).toEqual(before.paragraphs);
  });
});
