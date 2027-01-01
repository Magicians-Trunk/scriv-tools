import { describe, expect, it } from 'vite-plus/test';
import { assigned, layouts } from '../../test/compile-project.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { asTaken, ingestTrip } from '../../test/layout-ingest.ts';
import { bare, roundTrip } from '../../test/round-trip.ts';
import { AS_IS_LAYOUT } from '../compile/compile-settings.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import type { Scrformat } from '../compile/scrformat.ts';

/** Compile settings that lead each section back to its item, by a link or by its ID. */
const leading =
  (ids: boolean) =>
  ({ projectSettings: { options } }: CompileXml) =>
    void Object.assign(options, {
      convertLinksToMmd: true,
      links: { insertBackLinks: true, plainTextBackLinks: ids },
    });

/** Compile settings that lead each section back by its ID, with no layout for the headings. */
function asIs(settings: CompileXml) {
  leading(true)(settings);
  assigned(settings).find(({ typeId }) => typeId === 'T-HEADING')!.layoutId = AS_IS_LAYOUT;
}

/** Bare sections whose titles have no hashes. */
function plainTitles(format: Scrformat) {
  bare(format);
  layouts(format).textSection.titles = { mmdHashCount: 0 };
}

/** A text with each binder ID in a link back as `ID`, since the ingest makes items of its own. */
const withoutIds = (text: string) => text.replaceAll(/(\?id=|<ID:)[^)>]+/g, '$1ID');

const ITEMS: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: 'One' },
  { id: 'B', title: 'Beta', text: 'Two\\\nThree' },
];

describe('a file with links back to Scrivener', () => {
  it.each([
    ['links', false, bare],
    ['IDs', true, bare],
    ['links below plain titles', false, plainTitles],
    ['IDs below plain titles', true, plainTitles],
  ])('comes in with none of its %s in an item', async (_what, ids, format) => {
    const { file, again, items, otherwise } = await ingestTrip(
      format,
      ITEMS,
      leading(ids),
      undefined,
      [],
      asTaken,
    );
    expect(items).toEqual([
      ['Alpha', 'One'],
      ['Beta', 'Two', 'Three'],
    ]);
    expect(withoutIds(again)).toBe(withoutIds(file));
    expect(otherwise).toEqual([]);
  });

  it('comes in the same where a person wrote it with no links, which the compile then writes', async () => {
    const byHand = '# Alpha\n\nOne\n\n# Beta\n\nTwo\nThree';
    const { again, items } = await ingestTrip(bare, byHand, leading(true), undefined, [], asTaken);
    expect(items).toEqual([
      ['Alpha', 'One'],
      ['Beta', 'Two', 'Three'],
    ]);
    expect(withoutIds(again)).toBe('# Alpha\n\n<ID:ID>\nOne\n\n# Beta\n\n<ID:ID>\nTwo\nThree');
  });

  it('comes in where a section type takes no layout, whose text the link starts', async () => {
    const from: ItemSpec[] = [{ id: 'A', title: 'Alpha', text: 'One', section: 'T-HEADING' }];
    const { file, again, items } = await ingestTrip(bare, from, asIs, undefined, [], asTaken);
    expect(withoutIds(file)).toBe('<ID:ID>\nOne');
    expect(items).toEqual([['', 'One']]);
    expect(withoutIds(again)).toBe(withoutIds(file));
  });

  it('comes in from a section with no title, and from one with no text', async () => {
    const { file, again, items, otherwise } = await ingestTrip(
      bare,
      [
        { id: 'A', title: '', text: 'One' },
        { id: 'B', title: 'Beta', text: '' },
      ],
      leading(false),
      undefined,
      [],
      asTaken,
    );
    expect(items).toEqual([['', 'One'], ['Beta']]);
    expect(withoutIds(again)).toBe(withoutIds(file));
    expect(otherwise).toEqual([]);
  });

  it('takes an edit of the text, which goes back to the item', async () => {
    const trip = await roundTrip({
      a: { text: 'One' },
      fixture: { format: bare, compile: leading(true) },
      change: ['One', 'Uno'],
    });
    const { items, again } = await ingestTrip(
      bare,
      trip.file,
      leading(true),
      undefined,
      [],
      asTaken,
    );
    expect(trip.text).toEqual(['Uno']);
    expect(trip.again).toBe(trip.file);
    expect(items[0]).toEqual(['Alpha', 'Uno']);
    expect(withoutIds(again)).toBe(withoutIds(trip.again));
  });
});
