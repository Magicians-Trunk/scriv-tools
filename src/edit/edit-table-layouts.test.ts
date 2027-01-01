import { describe, expect, it } from 'vite-plus/test';
import type { FixtureFiles } from '../../test/fixture.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { table } from '../../test/rtf-builder.ts';
import { after, GRID, opened } from '../../test/table-edits.ts';
import { readParagraphs } from './edit-pieces.ts';
import type { CellLayout } from './edit-places.ts';
import { applyEdits } from './editable.ts';
import type { ItemEdit } from './editable.ts';
import { paragraphEdits } from './paragraph-edits.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';

/** A border drawn as a single line a point wide. */
const DRAWN = { style: 'brdrs', width: 20 };

/** Item A's paragraphs, read with each cell's layout. */
async function laidOut(text: string) {
  const { fixture, model } = await opened(text);
  return {
    fixture,
    read: readParagraphs(model.project, await model.documents.promises.text('A'), {
      layouts: true,
    }),
  };
}

/** Paragraphs as a form writes them back, without the index each was read at. */
const written = (paragraphs: Awaited<ReturnType<typeof laidOut>>['read']): WrittenParagraph[] =>
  paragraphs.map(({ paragraph: _place, ...each }) => each);

/** Saves edits to the project, and gives what item A reads after them. */
async function saved(fixture: FixtureFiles, edits: ItemEdit[]) {
  const model = await readModel(await openInMemory(fixture.dir, fixture.files));
  await saveProject(model.project, {
    documents: await applyEdits(model.project, model.documents.promises, edits),
  });
  return await after(fixture);
}

describe("a table's cell layouts", () => {
  it("are read only when asked for, on each cell's first paragraph", async () => {
    const { model } = await opened(GRID);
    const plain = readParagraphs(model.project, await model.documents.promises.text('A'));
    expect(plain.some(({ layout }) => layout)).toBe(false);
    const { read } = await laidOut(GRID);
    expect(read.map(({ layout }) => layout?.width)).toEqual([2160, 2160, 2160, 2160, 2160, 2160]);
    expect(read[0]!.layout!.borders).toEqual({
      top: { style: 'brdrnil' },
      left: { style: 'brdrnil' },
      bottom: { style: 'brdrnil' },
      right: { style: 'brdrnil' },
    });
  });

  it('say how a cell merges', async () => {
    const merged = table([[{ text: 'wide', merge: 'first' }, { merge: 'rest' }, { text: 'a' }]]);
    const { read } = await laidOut(merged);
    expect(read.map(({ layout }) => layout!.merge)).toEqual(['first', 'rest', undefined]);
  });

  it("give none for a cell its row's layout leaves out", async () => {
    const short = GRID.replace(/[^\n]*cellx4320\n/, '');
    expect((await laidOut(short)).read.map(({ layout }) => layout?.width)).toEqual([
      2160,
      undefined,
      2160,
      2160,
      2160,
      2160,
    ]);
  });

  it('make a cell as wide as written, with the borders written, and leave the rest', async () => {
    const { fixture, read } = await laidOut(GRID);
    const relaid = written(read).map((each) => {
      if (each.cell!.column !== 0) {
        return each;
      }
      const borders = { ...each.layout!.borders, top: DRAWN };
      return { ...each, layout: { width: 1000, borders } };
    });
    const edits = paragraphEdits('A', read, relaid);
    expect(edits.map(({ edit }) => edit.kind)).toEqual(['table']);
    const { layouts, rows } = await saved(fixture, edits);
    expect(layouts.map(({ cells }) => cells.map(({ right }) => right))).toEqual([
      [1000, 3160],
      [1000, 3160],
      [1000, 3160],
    ]);
    expect(layouts[0]!.cells[0]!.borders.top).toEqual(DRAWN);
    expect(layouts[0]!.cells[1]!.borders.top).toEqual({ style: 'brdrnil' });
    expect(rows[0]).toEqual(['head', 'more']);
  });

  it('change nothing when each is written as it was read', async () => {
    const { read } = await laidOut(GRID);
    expect(paragraphEdits('A', read, written(read))).toEqual([]);
  });

  it('lay out a new table as its cells say', async () => {
    const { fixture, read } = await laidOut('one');
    const layout: CellLayout = { width: 3000, borders: { bottom: DRAWN } };
    const cells = ['a', 'b'].map((text, column): WrittenParagraph => ({
      text: [{ text }],
      cell: { table: 0, row: 0, column, part: 0 },
      ...(column === 0 ? { layout } : {}),
    }));
    const { layouts, rows } = await saved(
      fixture,
      paragraphEdits('A', read, [...written(read), ...cells]),
    );
    expect(rows).toEqual([['a', 'b']]);
    expect(layouts[0]!.cells.map(({ right }) => right)).toEqual([3000, 5160]);
    expect(layouts[0]!.cells[0]!.borders).toEqual({ bottom: DRAWN });
  });
});
