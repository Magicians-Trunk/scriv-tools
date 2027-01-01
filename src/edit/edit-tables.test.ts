import { describe, expect, it } from 'vite-plus/test';
import { footnote, PARA, table } from '../../test/rtf-builder.ts';
import { projectDocuments } from '../document/document.ts';
import { shapeTable } from './edit-tables.ts';
import type { TableShape } from './table-shape.ts';
import { applyEdits } from './editable.ts';
import { saveProject } from '../project/save.ts';
import { GRID, opened, after, markdown, structured, cell } from '../../test/table-edits.ts';

const NEW_TABLE = '| a | b |\n| - | - |\n| 1 | 2 |\n';

describe('a new table', () => {
  it('goes in from Markdown, and the compile writes it', async () => {
    const { rows, compiled } = await markdown(`one${PARA}two`, (text) =>
      text.replace('one\n', `one\n\n${NEW_TABLE}`),
    );
    expect(rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(compiled).toContain('| a | b |');
    expect(compiled).toContain('| 1 | 2 |');
  });

  it('keeps its place among what else is added', async () => {
    const { words } = await markdown('one', (text) => `${text}\nmore\n\n${NEW_TABLE}\nlast\n`);
    expect(words).toEqual(['one', 'more', 'a', 'b', '1', '2', 'last']);
  });

  it('goes at the end, where the paragraph before gains a mark', async () => {
    const { words, rows } = await markdown('one', (text) => `${text}\n${NEW_TABLE}`);
    expect(words.at(0)).toBe('one');
    expect(rows).toHaveLength(2);
  });

  it('comes of a paragraph turned into a table, and a paragraph of a table', async () => {
    const { rows } = await markdown(`one${PARA}two`, (text) => text.replace('one', NEW_TABLE));
    expect(rows[0]).toEqual(['a', 'b']);
    const plain = await markdown(`${table([[{ text: 'only' }]])}\\pard after`, (text) =>
      text.replace(/\|.*\n\|.*\n/, 'plain\n'),
    );
    expect(plain.rows).toEqual([]);
    expect(plain.words).toContain('plain');
  });

  it('goes in from the structured form, in order with new paragraphs', async () => {
    const { words, rows, read } = await structured(`one${PARA}two`, ([one, two]) => [
      one!,
      { text: [{ text: 'before' }] },
      cell('a', 0, 0),
      cell('b', 0, 1),
      cell('c', 1, 0),
      cell('d', 1, 1),
      { text: [{ text: 'after' }] },
      two!,
    ]);
    expect(words).toEqual(['one', 'before', 'a', 'b', 'c', 'd', 'after', 'two']);
    expect(rows[1]).toEqual(['c', 'd']);
    expect(read[5]?.cell).toEqual({ table: 0, row: 1, column: 1, part: 0 });
  });

  it('takes a cell of several paragraphs, and pads a short row', async () => {
    const second = { ...cell('b2', 0, 1), cell: { table: 9, row: 0, column: 1, part: 1 } };
    const { rows } = await structured('one', ([one]) => [
      one!,
      cell('a', 0, 0),
      cell('b', 0, 1),
      second,
      cell('c', 1, 0),
    ]);
    expect(rows).toEqual([
      ['a', 'b/b2'],
      ['c', ''],
    ]);
  });

  it('goes in a document with no text', async () => {
    const { fixture, model } = await opened('');
    const documents = model.documents;
    const edit = { kind: 'table' as const, first: 0, count: 0, rows: [[[{ text: 'x' }]]] };
    await saveProject(model.project, {
      documents: await applyEdits(model.project, documents.promises, [{ item: 'A', edit }]),
    });
    expect((await after(fixture)).rows).toEqual([['x']]);
  });

  it('ends a style open where it goes before it, and the text after goes on in it', async () => {
    const text = `<$Scr_Ps::0>one${PARA}two<!$Scr_Ps::0>`;
    const { fixture, model } = await opened(text, {});
    const document = await projectDocuments(fixture.dir, fixture.files).promises.text('A');
    document.styleIds = ['S'];
    await shapeTable(model.project, document, 1, 0, [[[{ text: 'x' }]]]);
    // A table's first cell holds no paragraph style, so the style ends at the end of the paragraph.
    expect(document.paragraphs[0]!.content.at(-1)).toMatchObject({
      kind: 'style',
      closing: true,
      index: 0,
    });
    expect(document.paragraphs[1]!.content[0]).toMatchObject({ kind: 'text', text: 'x' });
    expect(document.paragraphs[2]!.content[0]).toMatchObject({ kind: 'style', closing: false });
  });
});

/** Saves a table edit of `count` paragraphs from `first` into this shape. */
async function shaped(text: string, first: number, count: number, rows: TableShape) {
  const { fixture, model } = await opened(text);
  const edit = { item: 'A', edit: { kind: 'table' as const, first, count, rows } };
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, [edit]),
  });
  return await after(fixture);
}

/** New paragraphs of a table's cell. */
const cellOf = (...words: string[]) => words.map((text) => ({ text: [{ text }] }));

describe('a table edit', () => {
  it('makes a new table, which the compile writes, before a paragraph or at the end', async () => {
    const { rows, compiled } = await shaped(`one${PARA}two`, 1, 0, [
      [cellOf('a'), cellOf('b')],
      [cellOf('1'), cellOf('2')],
    ]);
    expect(rows).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
    expect(compiled).toContain('| a | b |');
    expect(compiled).toContain('| 1 | 2 |');
    const end = await shaped('one', 1, 0, [[cellOf('a'), cellOf('b')]]);
    expect(end.words.at(0)).toBe('one');
    expect(end.rows).toEqual([['a', 'b']]);
  });

  it('makes a paragraph into a table', async () => {
    expect((await shaped(`one${PARA}two`, 0, 1, [[cellOf('a'), cellOf('b')]])).rows).toEqual([
      ['a', 'b'],
    ]);
  });

  it('takes a table out, where a paragraph beside it is typed over', async () => {
    const { rows, words } = await markdown(
      `one${PARA}${table([[{ text: 'only' }]])}\\pard end`,
      (text) => text.replace('one', 'uno').replace(/\|.*\n\|.*\n\n?/, ''),
    );
    expect(rows).toEqual([]);
    expect(words).toEqual(['uno', 'end']);
  });

  it('takes a cell of several paragraphs, and pads a short row', async () => {
    const { rows } = await shaped('one', 1, 0, [[cellOf('a'), cellOf('b', 'b2')], [cellOf('c')]]);
    expect(rows).toEqual([
      ['a', 'b/b2'],
      ['c', ''],
    ]);
  });

  it('gains a row, at its end or inside it, and changes a cell with it', async () => {
    const last = await shaped(GRID, 0, 6, [
      [[0], [1]],
      [[2], cellOf('changed')],
      [[4], [5]],
      [cellOf('new'), cellOf('row')],
    ]);
    expect(last.rows).toEqual([
      ['head', 'more'],
      ['left', 'changed'],
      ['low', 'end'],
      ['new', 'row'],
    ]);
    expect(last.compiled).toContain('| new | row |');
    const inside = await shaped(GRID, 0, 6, [
      [[0], [1]],
      [[2], [3]],
      [cellOf('new'), cellOf('row')],
      [[4], [5]],
    ]);
    expect(inside.rows.map(([first]) => first)).toEqual(['head', 'left', 'new', 'low']);
  });

  it('loses a row, even its last', async () => {
    expect(
      (
        await shaped(GRID, 0, 6, [
          [[0], [1]],
          [[4], [5]],
        ])
      ).rows,
    ).toEqual([
      ['head', 'more'],
      ['low', 'end'],
    ]);
    const last = await shaped(`${GRID}\\pard after`, 0, 6, [
      [[0], [1]],
      [[2], [3]],
    ]);
    expect(last.rows).toHaveLength(2);
    expect(last.words.at(-1)).toBe('after');
    expect(last.compiled).toContain('after');
  });

  it('gains and loses a column', async () => {
    const added = await shaped(GRID, 0, 6, [
      [[0], cellOf('new'), [1]],
      [[2], cellOf('x'), [3]],
      [[4], cellOf('y'), [5]],
    ]);
    expect(added.rows[1]).toEqual(['left', 'x', 'right']);
    expect(added.compiled).toContain('| left | x | right |');
    expect((await shaped(GRID, 0, 6, [[[1]], [[3]], [[5]]])).rows).toEqual([
      ['more'],
      ['right'],
      ['end'],
    ]);
  });

  it('gains and loses a paragraph of a cell', async () => {
    const gained = await shaped(GRID, 0, 6, [
      [[0], [1]],
      [[2, ...cellOf('next')], [3]],
      [[4], [5]],
    ]);
    expect(gained.rows[1]![0]).toBe('left/next');
    const two = table([[{ text: `one${PARA}two` }, { text: 'x' }]]);
    expect((await shaped(two, 0, 3, [[[0], [2]]])).rows).toEqual([['one', 'x']]);
  });

  it('keeps what a cell holds', async () => {
    const text = table([
      [{ text: `a${footnote('note')}` }, { text: 'b' }],
      [{ text: 'c' }, { text: 'd' }],
    ]);
    const { read } = await shaped(text, 0, 4, [
      [[0], [1]],
      [[2], [3]],
      [cellOf('e'), cellOf('f')],
    ]);
    expect(read[0]?.text).toContainEqual({ text: 'note', note: 'footnote' });
    expect(read.at(-1)?.cell).toEqual({ table: 0, row: 2, column: 1, part: 0 });
  });
});
