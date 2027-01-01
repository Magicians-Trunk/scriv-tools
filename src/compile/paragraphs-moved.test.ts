import { describe, expect, it } from 'vite-plus/test';
import { roundTrip } from '../../test/round-trip.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { reasonText } from './reason-text.ts';

/** Item A, with a paragraph that moves. */
const a = { text: `One here${PARA}${PARA}Moved words` };

/** HTML, which no paragraph of an item can stand for, so the item's change can't map back. */
const HTML = '<div>html</div>';

/** The compiled file with the paragraph taken out of A, and `put` in its place. */
const outOfA = (put: string) => (found: string) =>
  found.replace('\n\nMoved words', put === '' ? '' : `\n\n${put}`);

/** How many times the project holds the paragraph, in items A and B and the new document. */
const held = (trip: Awaited<ReturnType<typeof roundTrip>>) =>
  [...trip.text, ...trip.beta].filter((paragraph) => paragraph === 'Moved words').length +
  (trip.titles.includes('Gamma') ? 1 : 0);

describe('a paragraph that moves from one item to another', () => {
  it('maps back in both items, where both halves do', async () => {
    const trip = await roundTrip({
      a,
      change: [
        /One here[^]*/,
        (found) => outOfA('')(found).replace('Bee text', 'Bee text\n\nMoved words'),
      ],
    });
    expect(trip.text).toEqual(['One here']);
    expect(trip.beta).toEqual(['Bee text', '', 'Moved words']);
    expect(trip.again).toBe(trip.file);
  });

  it.each([
    [
      'the item that takes it',
      (found: string) =>
        outOfA('')(found).replace('Bee text', `Bee text\n\nMoved words\n\n${HTML}`),
      [['paragraph-half'], ['refused'], ['refused']],
    ],
    [
      'the item that gives it',
      (found: string) => outOfA(HTML)(found).replace('Bee text', 'Bee text\n\nMoved words'),
      [['refused'], ['refused'], ['paragraph-half']],
    ],
  ])('stays in its item, where %s refuses its half', async (_name, put, reasons) => {
    const trip = await roundTrip({ a, change: [/One here[^]*/, put] });
    expect(trip.text).toEqual(['One here', '', 'Moved words']);
    expect(trip.beta).toEqual(['Bee text']);
    expect(held(trip)).toBe(1);
    expect(trip.reasons).toEqual(reasons);
    expect(trip.again).toBe(trip.compiled);
  });
});

describe('a paragraph that may have moved with one word changed', () => {
  const was = 'See the long list below.';
  const now = 'See the short list below.';
  const pair = { file: 'out.md', was, now };
  const maybe = { reason: 'maybe-moved', was, now } as const;
  const moving = { text: `One here${PARA}${PARA}${was}` };
  const moved = (found: string) =>
    found.replace(`\n\n${was}`, '').replace('Bee text', `Bee text\n\n${now}`);
  const taken = (found: string) =>
    found.replace(`\n\n${was}`, '').replace('Bee text', `Bee text\n\n${now}\n\n${HTML}`);
  const given = (found: string) =>
    found.replace(was, HTML).replace('Bee text', `Bee text\n\n${now}`);
  const intoNew = (found: string) => `${found.replace(was, HTML)}\n\n# Gamma\n\n${now}`;

  it.each([
    ['the item that takes it', taken],
    ['the item that gives it', given],
    ['the item that gives it to a new document', intoNew],
  ])('is unsure and changes neither place, where %s refuses its half', async (_name, put) => {
    const trip = await roundTrip({ a: moving, change: [/One here[^]*/, put] });
    expect(trip.unsure).toEqual([pair]);
    expect(trip.report.changes.flatMap(({ reasons }) => reasons)).toContain(reasonText(maybe));
    expect(trip.text).toEqual(['One here', '', was]);
    expect(trip.beta).toEqual(['Bee text']);
    expect(trip.titles).toEqual(['Alpha', 'Beta']);
    expect(trip.again).toBe(trip.compiled);
  });

  it.each([
    ['the item that takes it', taken, ['One here'], ['Bee text'], ['Alpha', 'Beta']],
    [
      'the item that gives it',
      given,
      ['One here', '', was],
      ['Bee text', '', now],
      ['Alpha', 'Beta'],
    ],
    [
      'the item that gives it to a new document',
      intoNew,
      ['One here', '', was],
      ['Bee text'],
      ['Alpha', 'Beta', 'Gamma'],
    ],
  ])(
    'changes the place that maps back, where it is two changes and %s refuses its half',
    async (_name, put, text, beta, titles) => {
      const trip = await roundTrip({
        a: moving,
        change: [/One here[^]*/, put],
        twoChanges: [pair],
      });
      expect(trip.unsure).toEqual([]);
      expect(trip.text).toEqual(text);
      expect(trip.beta).toEqual(beta);
      expect(trip.titles).toEqual(titles);
    },
  );

  it('is not unsure where both places map back', async () => {
    const trip = await roundTrip({ a: moving, change: [/One here[^]*/, moved] });
    expect(trip.unsure).toEqual([]);
    expect(trip.again).toBe(trip.file);
  });

  it('is not unsure where the same words moved for sure beside it', async () => {
    const both = { text: `One here${PARA}${PARA}Moved words${PARA}${PARA}${was}` };
    const put = (found: string) =>
      found
        .replace(`Moved words\n\n${was}`, HTML)
        .replace('Bee text', `Bee text\n\nMoved words\n\n${now}`);
    const trip = await roundTrip({ a: both, change: [/One here[^]*/, put] });
    expect(trip.unsure).toEqual([]);
    expect(trip.again).toBe(trip.compiled);
  });
});

describe('a new paragraph that shares words with one that went from another item', () => {
  const [was, now] = ['See the list below.', 'See the notes below.'];
  const moving = { text: `One here${PARA}${PARA}${was}` };
  const change: [RegExp, (found: string) => string] = [
    /One here[^]*/,
    (found) => found.replace(was, HTML).replace('Bee text', `Bee text\n\n${now}`),
  ];

  it('is unsure and stays out, where the other item refuses its change', async () => {
    const trip = await roundTrip({ a: moving, change });
    expect(trip.unsure).toEqual([{ file: 'out.md', was, now }]);
    expect(trip.text).toEqual(['One here', '', was]);
    expect(trip.beta).toEqual(['Bee text']);
  });

  it('comes into its item, where the person says that it is two changes', async () => {
    const twoChanges = [{ file: 'out.md', was, now }];
    const trip = await roundTrip({ a: moving, change, twoChanges });
    expect(trip.text).toEqual(['One here', '', was]);
    expect(trip.beta).toEqual(['Bee text', '', now]);
    expect(trip.unsure).toEqual([]);
  });
});

describe('a paragraph that moves into a new document under a new heading', () => {
  it('maps back in the item and the new document, where both halves do', async () => {
    const trip = await roundTrip({
      a,
      change: [
        /One here[^]*/,
        (found) => outOfA('')(found).replace('# Beta', '# Gamma\n\nMoved words\n\n# Beta'),
      ],
    });
    expect(trip.text).toEqual(['One here']);
    expect(trip.titles).toEqual(['Alpha', 'Gamma', 'Beta']);
    expect(trip.again).toBe(trip.file);
  });

  it.each([
    [
      'the new document',
      (found: string) =>
        outOfA('')(found).replace('# Beta', `# Gamma\n\nMoved words\n\n${HTML}\n\n# Beta`),
      [['refused'], ['refused']],
    ],
    [
      'the item that gives it',
      (found: string) => outOfA(HTML)(found).replace('# Beta', '# Gamma\n\nMoved words\n\n# Beta'),
      [['refused'], ['paragraph-half']],
    ],
  ])('stays in its item, where %s refuses its half', async (_name, put, reasons) => {
    const trip = await roundTrip({ a, change: [/One here[^]*/, put] });
    expect(trip.text).toEqual(['One here', '', 'Moved words']);
    expect(trip.titles).toEqual(['Alpha', 'Beta']);
    expect(held(trip)).toBe(1);
    expect(trip.reasons).toEqual(reasons);
    expect(trip.again).toBe(trip.compiled);
  });
});

describe('a paragraph that moves past another item into a new document', () => {
  it('stays in its item, where the item that gives it refuses its half', async () => {
    const trip = await roundTrip({
      a,
      change: [/One here[^]*/, (found) => `${outOfA(HTML)(found)}\n\n# Gamma\n\nMoved words`],
    });
    expect(trip.text).toEqual(['One here', '', 'Moved words']);
    expect(trip.titles).toEqual(['Alpha', 'Beta']);
    expect(held(trip)).toBe(1);
    expect(trip.reasons).toEqual([
      ['refused'],
      ['refused'],
      ['paragraph-half'],
      ['paragraph-half'],
    ]);
    expect(trip.again).toBe(trip.compiled);
  });
});
