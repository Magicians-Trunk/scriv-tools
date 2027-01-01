import { describe, expect, it } from 'vite-plus/test';
import { footnote, PARA, table } from '../../test/rtf-builder.ts';
import { projectDocuments } from '../document/document.ts';
import { shapeTable } from './edit-tables.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';
import { applyEdits } from './editable.ts';
import { GRID, opened, ownMarkdown, markdown, structured, cell } from '../../test/table-edits.ts';

/** A table's paragraphs with each one's row and column given anew, in their new order. */
const moved =
  (place: (row: number, column: number) => [number, number]) => (paragraphs: WrittenParagraph[]) =>
    paragraphs
      .map((each) => {
        const [row, column] = place(each.cell!.row, each.cell!.column);
        return { ...each, cell: { ...each.cell!, row, column } };
      })
      .toSorted((a, b) => a.cell.row - b.cell.row || a.cell.column - b.cell.column);

const MERGED_ROW =
  'A row with merged cells cannot change. Change the words in its cells instead, or add a row at the end of the table.';

describe('a table reshaped', () => {
  it('gains a row in Markdown, at its end or inside it', async () => {
    const last = await markdown(GRID, (text) => `${text.trimEnd()}\n| new | row |\n`);
    expect(last.rows.at(-1)).toEqual(['new', 'row']);
    expect(last.rows).toHaveLength(4);
    expect(last.compiled).toContain('| new | row |');
    const inside = await markdown(GRID, (text) => text.replace('| low', '| new | row |\n| low'));
    expect(inside.rows.map(([first]) => first)).toEqual(['head', 'left', 'new', 'low']);
  });

  it('loses a row in Markdown, even its last', async () => {
    const { rows } = await markdown(GRID, (text) => text.replace('| left | right |\n', ''));
    expect(rows).toEqual([
      ['head', 'more'],
      ['low', 'end'],
    ]);
    const last = await markdown(`${GRID}\\pard after`, (text) =>
      text.replace('| low | end |\n', ''),
    );
    expect(last.rows).toHaveLength(2);
    expect(last.words.at(-1)).toBe('after');
    expect(last.compiled).toContain('after');
  });

  it('gains and loses a column in Markdown', async () => {
    const added = await markdown(GRID, (text) =>
      text
        .replace('| head | more |', '| head | new | more |')
        .replace('| - | - |', '| - | - | - |')
        .replace('| left | right |', '| left | x | right |')
        .replace('| low | end |', '| low | y | end |'),
    );
    expect(added.rows[1]).toEqual(['left', 'x', 'right']);
    expect(added.compiled).toContain('| left | x | right |');
    const lost = await markdown(GRID, (text) =>
      text
        .replace('| head | more |', '| more |')
        .replace('| - | - |', '| - |')
        .replace('| left | right |', '| right |')
        .replace('| low | end |', '| end |'),
    );
    expect(lost.rows).toEqual([['more'], ['right'], ['end']]);
  });

  it('changes a cell and its shape together', async () => {
    const { rows } = await markdown(GRID, (text) =>
      text.replace('right', 'changed').replace('| low | end |', '| low | end |\n| x | y |'),
    );
    expect(rows).toEqual([
      ['head', 'more'],
      ['left', 'changed'],
      ['low', 'end'],
      ['x', 'y'],
    ]);
  });

  it('gains and loses a paragraph of a cell', async () => {
    const gained = await markdown(GRID, (text) => text.replace('| left |', '| left<br>next |'));
    expect(gained.rows[1]![0]).toBe('left/next');
    const two = table([[{ text: `one${PARA}two` }, { text: 'x' }]]);
    const lost = await markdown(two, (text) => text.replace('one<br>two', 'one'));
    expect(lost.rows).toEqual([['one', 'x']]);
  });

  it('keeps what a cell holds, and the layout of what stays', async () => {
    const text = table([
      [{ text: `a${footnote('note')}` }, { text: 'b' }],
      [{ text: 'c' }, { text: 'd' }],
    ]);
    const { read } = await markdown(text, (written) =>
      written.replace('| c | d |', '| c | d |\n| e | f |'),
    );
    expect(read[0]?.text).toContainEqual({ text: 'note', note: 'footnote' });
  });

  it('gains and loses rows in the structured form', async () => {
    const added = await structured(GRID, (paragraphs) => [
      ...paragraphs,
      cell('e', 3, 0, 0),
      cell('f', 3, 1, 0),
    ]);
    expect(added.rows.at(-1)).toEqual(['e', 'f']);
    const lost = await structured(`${GRID}\\pard after`, (paragraphs) =>
      paragraphs.filter(({ cell: place }) => place?.row !== 2),
    );
    expect(lost.rows).toHaveLength(2);
    expect(lost.words.at(-1)).toBe('after');
  });

  it('adds after a table that lost its last row', async () => {
    const { words } = await structured(`${GRID}\\pard after`, (paragraphs) => {
      const kept = paragraphs.filter(({ cell: place }) => place?.row !== 2);
      return kept.toSpliced(-1, 0, { text: [{ text: 'new' }] });
    });
    expect(words.slice(-2)).toEqual(['new', 'after']);
  });

  it('loses a column in the structured form, and changes a cell too', async () => {
    const { rows } = await structured(GRID, (paragraphs) =>
      paragraphs
        .filter(({ cell: place }) => place?.column === 1)
        .map((each) => (each.cell?.row === 0 ? { ...each, text: [{ text: 'top' }] } : each)),
    );
    expect(rows).toEqual([['top'], ['right'], ['end']]);
  });

  it('leaves a row with merged cells as it is', async () => {
    const merged = table([
      [{ text: 'wide', merge: 'first' }, { merge: 'rest' }],
      [{ text: 'a' }, { text: 'b' }],
    ]);
    const { model } = await opened(merged);
    const lost = {
      item: 'A',
      edit: { kind: 'table' as const, first: 0, count: 4, rows: [[[2], [3]]] },
    };
    await expect(applyEdits(model.project, model.documents.promises, [lost])).rejects.toThrow(
      'merged cells',
    );
    const added = await markdown(merged, (text) => `${text.trimEnd()}\n| c | d |\n`);
    expect(added.rows.at(-1)).toEqual(['c', 'd']);
  });

  it('refuses what a table cannot take, and makes none of it', async () => {
    const merged = table([
      [{ text: 'wide', merge: 'first' }, { merge: 'rest' }],
      [{ text: 'a' }, { text: 'b' }],
    ]);
    const lost = await opened(merged);
    const kept = lost.structured[0]!.paragraphs.filter(({ cell: place }) => place?.row === 1);
    expect(await lost.paragraphEdits([{ item: 'A', paragraphs: kept }])).toEqual({
      edits: [],
      problems: [],
      refused: [{ item: 'A', reason: MERGED_ROW }],
    });
  });

  it('keeps a row short of cells as it is, and a cell emptied', async () => {
    const short = table([[{ text: 'a' }, { text: 'b' }], [{ text: 'c' }]]);
    const forms = await opened(short);
    expect((await forms.itemEdits('A', ownMarkdown(forms.markdown))).edits).toEqual([]);
    const { rows } = await structured(GRID, (paragraphs) =>
      paragraphs.filter(({ cell: place }) => place?.row !== 1 || place.column !== 1),
    );
    expect(rows[1]).toEqual(['left', '']);
  });

  it('stops on a table inside a table, on part of one, and inside a note', async () => {
    const { fixture, model } = await opened(GRID);
    const document = await projectDocuments(fixture.dir, fixture.files).promises.text('A');
    await expect(shapeTable(model.project, document, 1, 0, [])).rejects.toThrow('as a whole');
    document.paragraphs[0]!.format = { table: { depth: 2, inTable: true } };
    await expect(shapeTable(model.project, document, 0, 6, [[[0]]])).rejects.toThrow(
      'inside a table',
    );
    const across = await opened(`\\{\\\\Scrv_fn=a${PARA}b\\\\end_Scrv_fn\\}`);
    const held = await projectDocuments(across.fixture.dir, across.fixture.files).promises.text(
      'A',
    );
    await expect(shapeTable(model.project, held, 1, 0, [[[{ text: 'x' }]]])).rejects.toThrow(
      'across',
    );
  });

  it('stops on a table with no cell', async () => {
    const { fixture, model } = await opened('one');
    const document = await projectDocuments(fixture.dir, fixture.files).promises.text('A');
    await expect(shapeTable(model.project, document, 0, 0, [])).rejects.toThrow(
      'at least one cell',
    );
    await expect(shapeTable(model.project, document, 0, 0, [[]])).rejects.toThrow(
      'at least one cell',
    );
  });

  it('keeps the layout of a row or a column moved, wherever it goes', async () => {
    // The last row has a wider gap, and the second column is twice as wide as the first.
    const rows = GRID.replaceAll('cellx4320', 'cellx6480').split('\\row');
    rows[2] = rows[2]!.replace('trgaph108', 'trgaph200');
    const laid = rows.join('\\row');
    const up = await structured(
      laid,
      moved((row, column) => [[0, 2, 1][row]!, column]),
    );
    expect(up.rows).toEqual([
      ['head', 'more'],
      ['low', 'end'],
      ['left', 'right'],
    ]);
    expect(up.layouts.map(({ gap }) => gap)).toEqual([108, 200, 108]);
    const left = await structured(
      laid,
      moved((row, column) => [row, 1 - column]),
    );
    expect(left.rows[0]).toEqual(['more', 'head']);
    expect(left.layouts[0]!.cells.map(({ right }) => right)).toEqual([4320, 6480]);
  });

  it('leaves no word of the last row in a row that no longer is', async () => {
    const { fixture, model } = await opened(GRID);
    const document = await projectDocuments(fixture.dir, fixture.files).promises.text('A');
    document.paragraphs[4]!.row!.lastRow = true;
    document.paragraphs[1]!.format = {};
    await shapeTable(model.project, document, 0, 6, [[[0], [1]], [[4], [5]], [[{ text: 'x' }]]]);
    expect(document.paragraphs[2]!.row?.lastRow).toBeUndefined();
    expect(document.paragraphs.at(-1)?.end.lastRow).toBe(true);
  });
});
