import { describe, expect, it } from 'vite-plus/test';
import { layouts } from '../../test/compile-project.ts';
import { field, separators } from '../../test/fixture.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { roundTrip, spaced } from '../../test/round-trip.ts';
import type { SectionLayoutModel } from './scrformat-layouts.ts';
import type { Scrformat } from './scrformat.ts';

const sample = (text: string, spacing = String.raw`\sb240\sa480\fs24`) => ({
  document: field(String.raw`\pard${spacing} ${text}`),
});

const TEXTS = [
  { id: 'A', title: 'Alpha', text: 'One' },
  { id: 'B', title: 'Beta', text: 'Two' },
  { id: 'C', title: 'Gamma', text: 'Three' },
];

/** A format with paragraph spacing, these settings of its layout, and a separator between texts. */
const format =
  (settings: Partial<SectionLayoutModel>, between?: string) =>
  (model: Scrformat): void => {
    spaced(model);
    Object.assign(layouts(model).textSection, settings);
    if (between !== undefined) {
      model.separatorSettings.textSeparators = {
        ...separators('Single'),
        between: { type: 'Custom', text: between },
      };
    }
  };

const PARTS: [name: string, settings: Partial<SectionLayoutModel>][] = [
  ['a title', { formatting: { override: false, title: sample('x') } }],
  ['a prefix that runs into the title', { prefix: sample('Pre ') }],
  ['a suffix after the text', { suffix: sample(' post') }],
  [
    'a prefix after a spaced title',
    {
      formatting: { override: false, title: sample('x') },
      prefix: { ...sample('Pre '), afterTitle: true },
    },
  ],
];

describe.each([undefined, '***', '* <$title> *'])('with the separator %s', (between) => {
  it.each(PARTS)('an ingest takes the spacing of %s out of the text', async (_, settings) => {
    const trip = await ingestTrip(format(settings, between), TEXTS);
    expect(trip.items).toEqual([
      ['Alpha', 'One'],
      ['Beta', 'Two'],
      ['Gamma', 'Three'],
    ]);
    expect(trip.again).toBe(trip.file);
  });

  it.each(PARTS)(
    'an uncompile brings an edit back beside the spacing of %s',
    async (_, settings) => {
      const trip = await roundTrip({
        fixture: { format: format(settings, between) },
        change: ['Bee text', 'Bee said'],
      });
      expect([trip.text, trip.beta]).toEqual([['One'], ['Bee said']]);
      expect(trip.again).toBe(trip.file);
    },
  );
});

/** Writes the subtitles of each item, with space round them. */
function subtitled(model: Scrformat) {
  spaced(model);
  model.formattingOptions = { notesBeforeText: false, includeSubtitles: true };
  Object.assign(layouts(model).textSection, {
    include: { titles: true, synopses: true, text: true },
    formatting: { override: false, subtitles: sample('x') },
  });
}

describe('the spacing of the subtitles', () => {
  it('stays out of the text that an uncompile brings back', async () => {
    const trip = await roundTrip({
      fixture: { format: subtitled },
      a: { synopsis: 'Gist' },
      b: { synopsis: 'Gist too' },
      change: ['Bee text', 'Bee said'],
    });
    expect([trip.text, trip.beta]).toEqual([['One'], ['Bee said']]);
    expect(trip.again).toBe(trip.file);
  });

  // An ingest takes the subtitles as text of the item, with or without space round them.
  it('gives an ingest the words that it takes without it', async () => {
    const texts = TEXTS.map((text) => ({ ...text, synopsis: 'Gist' }));
    const tight = (model: Scrformat) => {
      subtitled(model);
      layouts(model).textSection.formatting = { override: false };
    };
    const wordsOf = async (from: (model: Scrformat) => void) =>
      (await ingestTrip(from, texts)).items.map((item) =>
        item.map((line) => line.replaceAll('*', '')).filter((line) => line !== ''),
      );
    const taken = await wordsOf(subtitled);
    expect(taken).toHaveLength(TEXTS.length);
    expect(taken).toEqual(await wordsOf(tight));
  });
});

describe.each([12, 18, 24, 40])('with plain text of %i points', (size) => {
  const plain = String.raw`\pard\sa${size * 20}\fs${size * 2} `;
  const beside = [{ id: 'P', title: 'P', include: false, text: `${plain}Plain` }];

  it.each([
    ['two empty lines', 'One\n\n\nTwo\n\nThree'],
    ['a list with empty lines between its items', 'One\n\n* a\n\n* b\n\nTwo'],
  ])('an ingest keeps %s', async (_, text) => {
    const file = `# Alpha\n\n${text}`;
    const trip = await ingestTrip(spaced, file, undefined, undefined, beside);
    expect(trip.again).toBe(file);
  });

  it('an uncompile keeps the empty lines between the items of a new list', async () => {
    const trip = await roundTrip({
      fixture: { format: spaced },
      a: { text: `${plain}One` },
      change: ['One', 'One\n\n* a\n\n* b'],
    });
    expect(trip.again).toBe(trip.file);
  });
});
