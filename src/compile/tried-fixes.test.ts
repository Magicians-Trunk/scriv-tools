import { describe, expect, it } from 'vite-plus/test';
import { emptySet } from './change-set.ts';
import type { NoMapBack } from './no-map-back.ts';
import { settledFile } from './tried-fixes.ts';
import type { TriesFile } from './tried-fixes.ts';

/** A file with a new heading at its start. */
const FILE = 'out.md';
const HEADING = '# New part';
const MARKDOWN = `${HEADING}\n\nNew text`;

/** The two places of the heading: in Alpha, and after it. */
const PLACES = [
  { into: 'A', level: 0, place: { under: 'A' }, title: 'Alpha', moves: [] },
  { into: 'DRAFT', level: 1, place: { after: 'A' }, title: 'Alpha', moves: [] },
];

/** Why the heading waits for a place. */
const SEVERAL: NoMapBack = {
  reason: 'several-places',
  places: PLACES.map(({ place }) => place),
  layouts: ['Section'],
};

/** Runs of a file whose heading compiles to it only at the places in the items `inside`. */
const compilesAt =
  (inside: readonly string[]): TriesFile =>
  async (set, { answers }) => {
    const into = answers[0]?.into;
    const change = {
      part: { kind: 'text' as const, item: 'A' },
      now: { start: 0, end: HEADING.length },
    };
    if (into === undefined) {
      set.unsureHeadings.push({
        file: FILE,
        heading: HEADING,
        nth: 0,
        in: 'A',
        under: '',
        follows: 'A',
        places: PLACES,
      });
    }
    const why = into === undefined ? SEVERAL : ({ reason: 'layout-text' } as const);
    const isIn = into !== undefined && inside.includes(into);
    set.files.push({ file: FILE, changes: [isIn ? change : { ...change, noMapBack: [why] }] });
  };

/** The change set of the file, once only the fixes that compile to it are left. */
async function settled(inside: readonly string[]) {
  const set = emptySet();
  await settledFile(set, FILE, MARKDOWN, compilesAt(inside));
  return { unsure: set.unsureHeadings, why: set.files.map((file) => file.changes[0]!.noMapBack) };
}

describe('settledFile', () => {
  it('leaves a heading to the person where more than one place compiles to the file', async () => {
    const { unsure, why } = await settled(['A', 'DRAFT']);
    expect(unsure).toMatchObject([{ places: PLACES }]);
    expect(why).toEqual([[SEVERAL]]);
  });

  it('takes the one place that compiles to the file, with nothing to ask', async () => {
    expect(await settled(['DRAFT'])).toEqual({ unsure: [], why: [undefined] });
  });

  it('says why where no place compiles to the file', async () => {
    expect(await settled([])).toEqual({ unsure: [], why: [[{ reason: 'layout-text' }]] });
  });
});
