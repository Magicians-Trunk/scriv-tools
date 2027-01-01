import { describe, expect, it } from 'vite-plus/test';
import { LINKS } from '../../test/compile-project.ts';
import {
  BULLETS,
  KINDS,
  LISTED,
  own,
  PLACES,
  prefixed,
  suffixed,
  untitled,
} from '../../test/layout-text.ts';
import { roundTrip } from '../../test/round-trip.ts';
import { PARA } from '../../test/rtf-builder.ts';

/** The same list as the layout's, as the end of an item's text. */
const SAME = BULLETS.slice(0, -PARA.length);

/** What changes the item's own `* red`, after the layout's list and what stands between the two. */
const ownRed = (put: (red: string) => string): readonly [RegExp, (found: string) => string] => [
  /(?<=\* red\n {4}\* blue\n+(?:# Alpha\n\n)?)\* red\n/u,
  put,
];

describe('a change to a file whose layout holds more than text', () => {
  it.each(PLACES.flatMap((place) => KINDS.map((kind) => ({ ...place, ...kind }))))(
    'comes back to the item, with $kind in $place',
    async ({ format, ...kind }) => {
      const trip = await roundTrip({
        a: { text: 'One two' },
        fixture: { format: format(kind), compile: LINKS },
        change: ['One two', 'One six'],
      });
      expect(trip.text).toEqual(['One six']);
      expect(trip.reasons).toEqual([undefined]);
      expect(trip.again).toBe(trip.file);
    },
  );
});

describe('a change to a list that the layout holds too', () => {
  const formats = [
    { where: 'before a title', format: prefixed(LISTED) },
    {
      where: 'before the text',
      format: untitled((layout) => void (layout.prefix = { document: own(LISTED) })),
    },
  ];
  const changes = [
    { what: 'a new word', put: () => '* green\n', text: ['green', 'blue'] },
    { what: 'a new item', put: (red: string) => `${red}* new\n`, text: ['red', 'new', 'blue'] },
  ];

  it.each(formats.flatMap((each) => changes.map((change) => ({ ...each, ...change }))))(
    'comes back to the item: $what, $where',
    async ({ format, put, text }) => {
      const trip = await roundTrip({ a: { text: SAME }, fixture: { format }, change: ownRed(put) });
      expect(trip.text).toEqual(text);
      expect(trip.again).toBe(trip.file);
    },
  );

  it('comes back to the item before a suffix', async () => {
    const trip = await roundTrip({
      a: { text: SAME },
      fixture: { format: suffixed(`${PARA}${LISTED}`) },
      change: ['* red', '* green'],
    });
    expect(trip.text).toEqual(['green', 'blue']);
    expect(trip.again).toBe(trip.file);
  });

  it.each(formats)(
    'gives the layout as the reason where its own list changes, $where',
    async ({ format }) => {
      const trip = await roundTrip({
        a: { text: SAME },
        fixture: { format },
        change: ['* red', '* green'],
      });
      expect(trip.text).toEqual(['red', 'blue']);
      expect(trip.reasons).toEqual([['layout-text']]);
    },
  );
});
