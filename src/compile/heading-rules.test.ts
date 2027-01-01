import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { bareSections } from '../../test/changed-back.ts';
import { orderWith } from '../../test/compile-orders.ts';
import { layouts, titled } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { readModel } from '../project/model.ts';
import type { SourceSettings } from '../steps/source-settings.ts';
import { compileModel } from './compile.ts';
import { ruledTitle } from './heading-rules.ts';
import type { HeadingAnswer } from './heading-rules.ts';
import type { Scrformat } from './scrformat.ts';
import { uncompile } from './uncompile.ts';

/** Titled sections, with one hash at every level. */
function flat(format: Scrformat) {
  titled(false)(format);
  bareSections(format);
  layouts(format).textSection.titles = { mmdHashCount: 1 };
}

/** Titled sections, whose titles are in capitals. */
function capitals(format: Scrformat) {
  titled(false)(format);
  bareSections(format);
  layouts(format).textSection.titles = { titleCase: 'Uppercase' };
}

/** Titled sections in capitals, with one hash at every level. */
function flatCapitals(format: Scrformat) {
  capitals(format);
  layouts(format).textSection.titles = { mmdHashCount: 1, titleCase: 'Uppercase' };
}

/** Titled sections in capitals, each with its number. */
function numbered(format: Scrformat) {
  capitals(format);
  layouts(format).textSection.titles = { titleCase: 'Uppercase', prefix: { text: '<$n>. ' } };
}

const ALPHA: ItemSpec = { id: 'A', title: 'Alpha', text: 'First text' };
const BETA: ItemSpec = { id: 'B', title: 'Beta', text: 'Bee text' };
const NEW: ItemSpec = { id: 'N', title: 'New part', text: 'New text' };
const MORE: ItemSpec = { id: 'M', title: 'More', text: 'More text' };

/** The project before: one item, with one in it. */
const NESTED: ItemSpec[] = [{ ...ALPHA, children: [BETA] }];

/**
 * The change set of an edit that compiles as the project does with `edited` as its items, with what
 * `typed` makes of the file by hand.
 */
async function edit(
  items: ItemSpec[],
  edited: ItemSpec[],
  format: (format: Scrformat) => void,
  settings: Partial<SourceSettings> = {},
  headingAnswers: HeadingAnswer[] = [],
  typed = (text: string) => text,
) {
  const committed = await readModel(await fixtureProject({ format, items }));
  committed.order = await orderWith(committed, { rules: {}, ...settings });
  const project = await readModel(await fixtureProject({ format, items }));
  const markdown = await compileModel(
    await readModel(await fixtureProject({ format, items: edited })),
  );
  const read = async () => typed(markdown);
  return await uncompile({ committed, project, output: 'out.md', read, headingAnswers });
}

/** The title and the place of each new document. */
const made = (set: Awaited<ReturnType<typeof edit>>) =>
  set.documents.map(({ item, place }) => ({ title: item.title, place }));

/** The first reason of each change that can't map back. */
const reasons = (set: Awaited<ReturnType<typeof edit>>) =>
  set.files.flatMap(({ changes }) =>
    changes.flatMap(({ noMapBack }) => noMapBack?.slice(0, 1).map(({ reason }) => reason) ?? []),
  );

/** The new heading of the tests of its place. */
const PLACED = { file: 'out.md', heading: '# New part', nth: 0 };

describe('the place of a new heading that more than one place writes', () => {
  it('is unsure with no setting, and names each place that it can take', async () => {
    const set = await edit(NESTED, [...NESTED, NEW], flat);
    expect(made(set)).toEqual([]);
    expect(set.unsureHeadings).toEqual([
      {
        ...PLACED,
        in: 'B',
        under: '\n\nNew text',
        follows: 'B',
        places: [
          { into: 'B', level: 0, place: { under: 'B' }, title: 'Beta', moves: [] },
          { into: 'A', level: 1, place: { after: 'B' }, title: 'Beta', moves: [] },
          { into: 'DRAFT', level: 2, place: { after: 'A' }, title: 'Alpha', moves: [] },
        ],
      },
    ]);
    expect(reasons(set)).toEqual(['several-places', 'several-places']);
  });

  it.each([
    ['inside', { under: 'B' }],
    ['beside', { after: 'B' }],
    ['top', { after: 'A' }],
  ] as const)('is the one that the setting %s gives', async (newHeadingPlace, place) => {
    const set = await edit(NESTED, [...NESTED, NEW], flat, { newHeadingPlace });
    expect(made(set)).toEqual([{ title: 'New part', place }]);
    expect(set.unsureHeadings).toEqual([]);
    expect(reasons(set)).toEqual([]);
  });

  it.each([
    ['B', { under: 'B' }],
    ['A', { after: 'B' }],
    ['DRAFT', { after: 'A' }],
  ])('is the one in the item %s that the person gives, over the setting', async (into, place) => {
    const settings: Partial<SourceSettings> = { newHeadingPlace: into === 'B' ? 'top' : 'inside' };
    const answers = [{ ...PLACED, into }];
    const set = await edit(NESTED, [...NESTED, NEW], flat, settings, answers);
    expect(made(set)).toEqual([{ title: 'New part', place }]);
  });

  it('stays unsure where the setting gives a place that needs items moved', async () => {
    const edited = [{ ...ALPHA, children: [NEW, BETA] }];
    const beside = await edit(NESTED, edited, flat, { newHeadingPlace: 'beside' });
    const top = await edit(NESTED, edited, flat, { newHeadingPlace: 'top' });
    const inside = await edit(NESTED, edited, flat, { newHeadingPlace: 'inside' });
    for (const set of [beside, top]) {
      expect(made(set)).toEqual([]);
      expect(set.unsureHeadings).toMatchObject([
        {
          places: [
            { level: 0, moves: [] },
            { level: 1, moves: ['B'] },
          ],
        },
      ]);
    }
    expect(made(inside)).toEqual([{ title: 'New part', place: { under: 'A' } }]);
  });

  it('moves the items that the place of the person needs into the new document', async () => {
    const edited = [{ ...ALPHA, children: [NEW, BETA] }];
    const set = await edit(NESTED, edited, flat, {}, [{ ...PLACED, into: 'DRAFT' }]);
    expect(made(set)).toEqual([{ title: 'New part', place: { after: 'A' } }]);
    expect(set.documents[0]!.moves).toEqual(['B']);
    expect(set.unsureHeadings).toEqual([]);
    expect(reasons(set)).toEqual([]);
  });

  it('goes by the answer of each of two headings that read the same', async () => {
    const edited = [...NESTED, NEW, { ...NEW, id: 'O', text: 'Other text' }];
    const first = await edit(NESTED, edited, flat, {}, [{ ...PLACED, into: 'DRAFT' }]);
    const [made1] = first.documents;
    expect(first.unsureHeadings).toMatchObject([
      {
        nth: 1,
        places: [
          { level: 0, place: { under: made1!.item.id }, title: 'New part' },
          { level: 1, place: { after: made1!.item.id }, title: 'New part' },
        ],
      },
    ]);
    const answers = [
      { ...PLACED, into: 'DRAFT' },
      { ...PLACED, nth: 1, into: '# New part 0' },
    ];
    const both = await edit(NESTED, edited, flat, {}, answers);
    expect(made(both)).toEqual([
      { title: 'New part', place: { after: 'A' } },
      { title: 'New part', place: { under: both.documents[0]!.item.id } },
    ]);
  });
});

/** The new heading typed in capitals and small letters. */
const mixed = (text: string) => text.replace('NEW PART', 'New Part');

describe('the case of a new title in a layout that writes capitals', () => {
  const written = { file: 'out.md', heading: '# NEW PART', nth: 0 };

  it('is unsure with no setting, and names each title that it can stand for', async () => {
    const set = await edit([ALPHA], [ALPHA, NEW], capitals);
    expect(made(set)).toEqual([]);
    expect(set.unsureHeadings).toEqual([
      {
        ...written,
        in: 'A',
        under: '\n\nNew text',
        titles: [
          { titleCase: 'as-written', title: 'NEW PART' },
          { titleCase: 'title-case', title: 'New Part' },
          { titleCase: 'sentence-case', title: 'New part' },
        ],
      },
    ]);
    expect(reasons(set)).toEqual(['title-case', 'title-case']);
  });

  it.each([
    ['as-written', 'NEW PART'],
    ['title-case', 'New Part'],
    ['sentence-case', 'New part'],
  ] as const)('is %s by the setting, or by the person over it', async (titleCase, title) => {
    const edited = [ALPHA, NEW];
    const set = await edit([ALPHA], edited, capitals, { newTitleCase: titleCase });
    const other = titleCase === 'as-written' ? 'title-case' : 'as-written';
    const answers = [{ ...written, titleCase }];
    const said = await edit([ALPHA], edited, capitals, { newTitleCase: other }, answers);
    expect(made(set)).toEqual([{ title, place: { after: 'A' } }]);
    expect(made(said)).toEqual([{ title, place: { after: 'A' } }]);
    expect([...reasons(set), ...set.unsureHeadings]).toEqual([]);
  });

  it.each([{}, { newTitleCase: 'as-written' }] as const)(
    'refuses a heading typed in other letters, with the settings %o',
    async (settings) => {
      const heading = { file: 'out.md', heading: '# New Part', nth: 0 };
      const answers: HeadingAnswer[] = [{ ...heading, titleCase: 'as-written' }];
      const set = await edit([ALPHA], [ALPHA, NEW], capitals, settings, [], mixed);
      const said = await edit([ALPHA], [ALPHA, NEW], capitals, settings, answers, mixed);
      for (const each of [set, said]) {
        expect(made(each)).toEqual([]);
        expect(each.unsureHeadings).toEqual([]);
        expect(reasons(each)).toEqual(['title-case', 'title-case']);
      }
    },
  );

  it('offers a title that two cases give once', async () => {
    const set = await edit([ALPHA], [ALPHA, MORE], capitals);
    expect(set.unsureHeadings).toMatchObject([
      { titles: [{ title: 'MORE' }, { titleCase: 'title-case', title: 'More' }] },
    ]);
  });

  it.each([[{}], [{ newTitleCase: 'as-written' }]] as const)(
    'takes a title that got another number for no new title, with the settings %o',
    async (settings) => {
      const set = await edit([ALPHA, BETA], [ALPHA, MORE, BETA], numbered, settings);
      expect(set.items).toEqual([]);
      expect(set.gone).toEqual([]);
      expect(set.unsureHeadings.map(({ heading }) => heading)).toEqual(
        'newTitleCase' in settings ? [] : ['# 2. MORE'],
      );
      expect(made(set)).toEqual(
        'newTitleCase' in settings ? [{ title: 'MORE', place: { after: 'A' } }] : [],
      );
    },
  );

  it('asks the place first, and then the case', async () => {
    const place = await edit(NESTED, [...NESTED, NEW], flatCapitals);
    const letters = await edit(NESTED, [...NESTED, NEW], flatCapitals, { newHeadingPlace: 'top' });
    const [first] = place.unsureHeadings;
    const [second] = letters.unsureHeadings;
    expect(Object.keys(first!)).toContain('places');
    expect(Object.keys(second!)).toContain('titles');
  });
});

describe('ruledTitle', () => {
  it.each([
    ["THE PART'S 2ND END", "The Part's 2nd End", "The part's 2nd end"],
    ['2ND STEPS', '2nd Steps', '2nd steps'],
    ['3 WAYS: ÉTÉ', '3 Ways: Été', '3 Ways: été'],
  ])('reads %s', (title, each, first) => {
    expect(ruledTitle(title, 'as-written')).toBe(title);
    expect(ruledTitle(title, 'title-case')).toBe(each);
    expect(ruledTitle(title, 'sentence-case')).toBe(first);
  });
});
