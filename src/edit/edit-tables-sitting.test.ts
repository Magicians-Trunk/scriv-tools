import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { cell, GRID, opened, structured } from '../../test/table-edits.ts';
import { PARA, rtfDocument, table } from '../../test/rtf-builder.ts';
import { projectDocuments, readDocumentText } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { openInMemory } from '../project/project.ts';
import { markupText } from '../rtf/markup.ts';
import type { MarkupNode } from '../rtf/markup.ts';
import { same } from '../rtf/rich-text.ts';
import type { Paragraph } from './edit-markers.ts';
import { removeParagraphs } from './edit.ts';
import { readParagraphs } from './edit-pieces.ts';
import { NOTE_ACROSS } from './edit-places.ts';
import { shapeTable } from './edit-tables.ts';
import type { TableShape } from './table-shape.ts';
import { applyEdits } from './editable.ts';

/** What Scrivener 3.5.2 saved before and after each table edit of the sitting. */
const EDITS = heldFixture('sitting-table-edits');
/** A project of the sitting, with the styles that those edits used. */
const STYLED = heldFixture('scrivener-sitting/sitting-4.scriv');

const project = await openInMemory(STYLED.dir, STYLED.held());

const saved = async (name: string) =>
  await projectDocuments(EDITS.dir, EDITS.held()).promises.text(name);

const words = ({ paragraphs }: Pick<DocumentText, 'paragraphs'>) =>
  paragraphs.map(({ content }) => markupText(content));

/** What a node writes: its text, or its marker as Scrivener writes it. */
const written = (node: MarkupNode) => ('source' in node ? node.source : markupText([node]));

/** A paragraph without the looks of its text: its layout, its marker, what it writes and its end. */
const shapeOf = ({ format, marker, content, end }: Paragraph) => ({
  format,
  marker: marker?.map(({ text }) => text),
  content: content.map(written).join(''),
  end: end.kind,
  isLastRow: end.lastRow === true,
});

/** How each cell of each row of a table merges. */
const merges = ({ paragraphs }: DocumentText) =>
  paragraphs.flatMap(({ row }) => (row ? [row.cells.map(({ merge }) => merge)] : []));

/** A sample's document from before an edit, with its table given a shape. */
async function shaped(name: string, first: number, count: number, shape: TableShape) {
  const document = await saved(`${name}-before`);
  await shapeTable(project, document, first, count, shape);
  return document;
}

/** Why an edit of a sample's first table stops, and whether that leaves the document as it was. */
async function stopOf(name: string, count: number, shape: TableShape) {
  const document = await saved(`${name}-before`);
  const was = structuredClone(document);
  const reason = await shapeTable(project, document, 0, count, shape).then(
    () => undefined,
    (error: Error) => error.message,
  );
  return { reason, isKept: same(document, was) };
}

/** A numbered list item that goes in a cell. */
const item = (text: string) => ({ text, list: { ordered: true, level: 0 } });

/** A numbered list item of the structured form, in the second cell of a table's second row. */
const itemAt = (text: string, part: number) => ({
  ...item(text),
  text: [{ text }],
  cell: { table: 0, row: 1, column: 1, part },
});

/** A text that starts a footnote, which goes on into the next paragraph, and one that ends it. */
const STARTS = String.raw`a\{\\Scrv_fn=one`;
const ENDS = String.raw`two\\end_Scrv_fn\}`;

describe('a new paragraph of a cell, as Scrivener makes it', () => {
  it('takes a paragraph style, a list and a heading, each ended in its cell', async () => {
    const made = await shaped('styled-cells', 0, 4, [
      [
        [0, { text: 'Added quote', style: 'Block Quote' }],
        [1, { text: 'Added item', list: { ordered: false, level: 0 } }],
      ],
      [[2, { text: 'Added heading', style: 'Heading 1' }], [3]],
    ]);
    const now = made.paragraphs.map(shapeOf);
    const after = (await saved('styled-cells-after')).paragraphs.map(shapeOf);
    // Scrivener leaves an empty pair of heading tags after the heading's words.
    after[5]!.content = after[5]!.content.replace('<$Scr_H::1><!$Scr_H::1>', '');
    expect(now).toEqual(after);
    expect(now[5]!.content).toBe(
      '<$ScrKeepWithNext><$Scr_H::1><$Scr_Ps::1>Added heading<!$Scr_H::1><!$Scr_Ps::1>',
    );
  });

  it('comes in from the structured form, in a cell it joins and in a new row', async () => {
    const { rows, read } = await structured(GRID, (paragraphs) => [
      ...paragraphs.slice(0, 4),
      itemAt('one', 1),
      itemAt('two', 2),
      ...paragraphs.slice(4),
      { ...cell('head', 3, 0, 0), style: 'Heading 1' },
      { ...cell('level', 3, 1, 0), level: 2 },
    ]);
    expect(rows[1]).toEqual(['left', 'right/one/two']);
    expect(rows[3]).toEqual(['head', 'level']);
    expect(read.map(({ style, level, list }) => style ?? level ?? list?.ordered)).toEqual([
      ...Array.from({ length: 4 }, () => undefined),
      true,
      true,
      undefined,
      undefined,
      'Heading 1',
      2,
    ]);
  });

  it('numbers on through the items of its cell', async () => {
    const document = readDocumentText(rtfDocument(GRID));
    await shapeTable(project, document, 0, 6, [
      [[0], [1, item('one'), item('two')]],
      [[2], [3]],
      [[4], [5]],
    ]);
    const markers = document.paragraphs.flatMap(({ marker = [] }) => marker);
    expect(markers.map(({ text }) => text)).toEqual(['\t1.\t', '\t2.\t']);
  });

  it('gives a plain cell under a code span the look of plain text', async () => {
    const document = readDocumentText(rtfDocument('one'));
    const code = [{ text: 'code', style: 'Code Span' }];
    await shapeTable(project, document, 0, 0, [
      [[{ text: 'plain' }], [{ text: code }]],
      [[{ text: 'a' }], [{ text: 'b' }]],
    ]);
    const [plain, , a, b] = document.paragraphs.map(({ end }) => end.format);
    expect([a, b]).toEqual([plain, plain]);
  });

  it('gives a plain cell under it no look or list, but how its lines line up', async () => {
    const document = readDocumentText(rtfDocument('one'));
    await shapeTable(project, document, 0, 0, [
      [
        [{ text: 'plain' }],
        [{ text: 'h1', style: 'Heading 1' }],
        [{ text: 'h2', level: 2 }],
        [item('i')],
      ],
      [[{ text: 'a' }], [{ text: 'b' }], [{ text: 'c' }], [{ text: 'd' }]],
    ]);
    const [plain, ...others] = document.paragraphs.slice(4, 8);
    expect(others.map(({ format }) => format)).toEqual(others.map(() => plain!.format));
    expect(others.map(({ end }) => end.format)).toEqual(others.map(() => plain!.end.format));
    const centred = readDocumentText(rtfDocument('one'));
    const looks = { alignments: [[['center' as const]]] };
    await shapeTable(
      project,
      centred,
      0,
      0,
      [[[item('item')]], [[{ text: 'a' }]]],
      undefined,
      looks,
    );
    expect(centred.paragraphs[1]!.format).toEqual({ ...plain!.format, alignment: 'center' });
  });
});

describe('a table with merged cells, as Scrivener lets it change', () => {
  const HELD: TableShape = [
    [[0], [1]],
    [[2], [3]],
    [[4], [5]],
  ];
  const NEW_ROW: TableShape[number] = [[], [{ text: 'Added merged' }]];

  it('gains a row at its end, and keeps the merged cells', async () => {
    const made = await shaped('merged-cells', 0, 6, [...HELD, NEW_ROW]);
    const after = await saved('merged-cells-after');
    expect(words(made)).toEqual(words(after));
    expect(merges(made)).toEqual(merges(after));
  });

  it('keeps its other rows and its columns', async () => {
    const reason =
      'This table has merged cells, so its rows and columns cannot change. It takes a new row only at its end.';
    const others: TableShape[] = [
      [HELD[0]!, HELD[1]!, NEW_ROW, HELD[2]!],
      [HELD[0]!, HELD[1]!, [[5], [4]]],
      [...HELD, [...NEW_ROW, []]],
    ];
    for (const shape of others.slice(0, -1)) {
      expect(await stopOf('merged-cells', 6, shape)).toEqual({ reason, isKept: true });
    }
    // A wider row makes each row wider, also the merged ones.
    expect(await stopOf('merged-cells', 6, others.at(-1)!)).toEqual({
      reason:
        'A row with merged cells cannot change. Change the words in its cells instead, or add a row at the end of the table.',
      isKept: true,
    });
  });

  it('loses a last row that no merged cell reaches, and takes another in its place', async () => {
    const lost = await shaped('merged-cells', 0, 6, HELD.slice(0, 2));
    expect(words(lost)).toEqual(['Merged down', 'one', '', 'two', 'After.']);
    const other = await shaped('merged-cells', 0, 6, [...HELD.slice(0, 2), NEW_ROW]);
    expect(words(other).slice(4)).toEqual(['', 'Added merged', 'After.']);
    expect(merges(other)).toEqual(merges(await saved('merged-cells-before')));
  });

  it('takes a cell that a short row lacks, and moves none', async () => {
    const merged = table([[{ text: 'wide', merge: 'first' }, { merge: 'rest' }], [{ text: 'a' }]]);
    const shapeWith = async (row: TableShape[number]) => {
      const document = readDocumentText(rtfDocument(merged));
      await shapeTable(project, document, 0, 3, [[[0], [1]], row]);
      return words(document);
    };
    expect(await shapeWith([[2], [{ text: 'b' }]])).toEqual(['wide', '', 'a', 'b']);
    await expect(shapeWith([[{ text: 'x' }], [2]])).rejects.toThrow('merged cells');
  });
});

describe('a table inside a table', () => {
  it('is in a cell of the one table around it, whose layout says so', async () => {
    const document = await saved('nested-table-before');
    const read = readParagraphs(project, document, { layouts: true });
    expect(read.map(({ cell: place }) => place && [place.table, place.row, place.column])).toEqual([
      [0, 0, 0],
      [0, 0, 1],
      [0, 0, 1],
      [0, 1, 0],
      [0, 1, 1],
      undefined,
    ]);
    expect(read.map(({ layout }) => layout?.width)).toEqual([
      4320,
      4320,
      undefined,
      4320,
      4320,
      undefined,
    ]);
    expect(read.map(({ layout }) => layout?.holdsTable)).toEqual([
      undefined,
      true,
      ...Array.from({ length: 4 }, () => undefined),
    ]);
  });

  it('keeps the rest of the table around it, which is no table of its own', async () => {
    const document = await saved('nested-table-before');
    await expect(shapeTable(project, document, 2, 3, [[[3], [4]]])).rejects.toThrow('as a whole');
    expect(() => removeParagraphs(document, 2, 3)).toThrow('part of one');
  });

  it('keeps its rows, and so does the table around it', async () => {
    const { paragraphs } = await saved('nested-table-before');
    const shape: TableShape = [
      [[0], [1]],
      [[{ text: 'x' }], []],
    ];
    expect(await stopOf('nested-table', paragraphs.length - 1, shape)).toEqual({
      reason:
        'A table inside a table keeps its rows and columns, and so does the table around it. Change the words in the cells instead.',
      isKept: true,
    });
  });
});

describe('a table with a note that runs across paragraphs', () => {
  it('gains a row where the note comes in from above the table, as Scrivener makes it', async () => {
    const made = await shaped('note-into-table', 1, 4, [
      [[1], [2]],
      [[{ text: 'Added note' }], []],
      [[3], [4]],
    ]);
    const after = await saved('note-into-table-after');
    expect(made.paragraphs.map(shapeOf)).toEqual(after.paragraphs.map(shapeOf));
  });

  it('gains a row there from the structured form too', async () => {
    const forms = await opened(`${STARTS}${PARA}${table([[{ text: ENDS }, { text: 'b' }]])}`);
    const { paragraphs } = forms.structured[0]!;
    const { edits, refused } = await forms.paragraphEdits([
      { item: 'A', paragraphs: [...paragraphs, cell('c', 1, 0, 0), cell('d', 1, 1, 0)] },
    ]);
    expect(refused).toEqual([]);
    const { project: own, documents } = forms.model;
    const made = await applyEdits(own, documents.promises, edits);
    const text = words(made.get('A')!.content);
    expect(text).toHaveLength(5);
    expect(text.slice(2)).toEqual(['b', 'c', 'd']);
  });

  it('stops on an edit that would part the note', async () => {
    const parted: TableShape[] = [
      [
        [[2], [1]],
        [[3], [4]],
      ],
      [
        [[{ text: 'x' }], []],
        [[1], [2]],
        [[3], [4]],
      ],
      [[[3], [4]]],
    ];
    for (const shape of parted) {
      await expect(shaped('note-into-table', 1, 4, shape)).rejects.toThrow(NOTE_ACROSS);
    }
    await expect(shaped('note-into-table', 1, 0, [[[{ text: 'x' }]]])).rejects.toThrow(NOTE_ACROSS);
  });

  it('takes a note from cell to cell whole, or not at all', async () => {
    const text = rtfDocument(
      table([
        [{ text: STARTS }, { text: ENDS }],
        [{ text: 'c' }, { text: 'd' }],
      ]),
    );
    const paragraphsAfter = async (shape: TableShape) => {
      const document = readDocumentText(text);
      await shapeTable(project, document, 0, 4, shape);
      return document.paragraphs.length;
    };
    expect(await paragraphsAfter([[[2], [3]]])).toBe(2);
    expect(
      await paragraphsAfter([
        [[2], [3]],
        [[0], [1]],
      ]),
    ).toBe(4);
    await expect(
      paragraphsAfter([
        [[0], []],
        [[2], [3]],
      ]),
    ).rejects.toThrow(NOTE_ACROSS);
    await expect(paragraphsAfter([[[1]], [[2]]])).rejects.toThrow(NOTE_ACROSS);
  });

  it('stops on a table that ends inside a note', async () => {
    const document = readDocumentText(
      rtfDocument(`${table([[{ text: 'a' }, { text: STARTS }]])}\\pard ${ENDS}`),
    );
    const shape: TableShape = [
      [[0], [1]],
      [[{ text: 'x' }], []],
    ];
    await expect(shapeTable(project, document, 0, 2, shape)).rejects.toThrow(NOTE_ACROSS);
  });
});
