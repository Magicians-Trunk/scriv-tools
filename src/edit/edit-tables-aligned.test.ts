import { describe, expect, it } from 'vite-plus/test';
import { PLAIN, table } from '../../test/rtf-builder.ts';
import { cell, GRID, markdown, opened, structured } from '../../test/table-edits.ts';

/** How the lines of each cell line up, row by row, where they do not start at the left. */
function sides({ read }: Awaited<ReturnType<typeof markdown>>) {
  const rows: (string | undefined)[][] = [];
  for (const { cell: place, alignment } of read) {
    if (place) {
      (rows[place.row] ??= [])[place.column] = alignment;
    }
  }
  return rows;
}

/** A table whose first column is centred, but for one cell, and whose second is justified. */
const MIXED = table([
  [
    { text: 'head', align: 'qc' },
    { text: 'more', align: 'qj' },
  ],
  [
    { text: 'left', align: 'qr' },
    { text: 'right', align: 'qj' },
  ],
]);

const none = undefined;

describe("the alignment of a table's columns", () => {
  it('comes from the alignment row, for each cell of the column', async () => {
    const made = await markdown(GRID, (text) => text.replace('| - | - |', '| :-: | --: |'));
    expect(sides(made)).toEqual(Array.from({ length: 3 }, () => ['center', 'right']));
    expect(made.compiled).toContain('| :-----: | -----: |');
  });

  it('stays where the alignment row says none, with a new cell as the one above it', async () => {
    const made = await markdown(MIXED, (text) => `${text.trimEnd()}\n| new | row |\n`);
    expect(sides(made)).toEqual([
      ['center', 'justified'],
      ['right', 'justified'],
      ['right', 'justified'],
    ]);
  });

  it('goes back to the left where the alignment row says so, but for a cell of its own', async () => {
    const made = await markdown(MIXED, (text) => text.replace('| - | - |', '| :-- | - |'));
    expect(sides(made)).toEqual([
      [none, 'justified'],
      ['right', 'justified'],
    ]);
  });

  it('keeps a cell with an alignment of its own where its column stays as it was', async () => {
    const made = await markdown(MIXED, (text) =>
      text.replace('| - | - |', '| :-: | - |').replace('| left |', '| new |'),
    );
    expect(sides(made)).toEqual([
      ['center', 'justified'],
      ['right', 'justified'],
    ]);
  });

  it('comes in with a new table', async () => {
    const made = await markdown(
      `${PLAIN}words`,
      (text) => `${text}\n| a | b |\n| --: | - |\n| c | d |\n`,
    );
    expect(sides(made)).toEqual([
      ['right', none],
      ['right', none],
    ]);
  });

  it('changes in the structured form, cell by cell', async () => {
    const made = await structured(GRID, (paragraphs) =>
      paragraphs.map((each) => (each.cell?.row === 1 ? { ...each, alignment: 'right' } : each)),
    );
    expect(sides(made)).toEqual([
      [none, none],
      ['right', 'right'],
      [none, none],
    ]);
    const added = await structured(`${PLAIN}words`, (paragraphs) => [
      ...paragraphs,
      { ...cell('a', 0, 0), alignment: 'center' },
    ]);
    expect(sides(added)).toEqual([['center']]);
  });

  it('is refused on a paragraph outside a table', async () => {
    const forms = await opened(`${PLAIN}words`);
    const paragraphs = forms.structured[0]!.paragraphs.map((each) => ({
      ...each,
      alignment: 'center' as const,
    }));
    const { edits, refused } = await forms.paragraphEdits([{ item: 'A', paragraphs }]);
    expect({ edits, refused }).toEqual({
      edits: [],
      refused: [{ item: 'A', reason: expect.stringContaining('only in a table cell') }],
    });
  });
});
