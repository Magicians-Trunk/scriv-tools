import { describe, expect, it } from 'vite-plus/test';
import { STYLES } from '../../test/fixture.ts';
import { roundTrip, spaced } from '../../test/round-trip.ts';
import type { Trip } from '../../test/round-trip.ts';
import { rawIn } from './file-gaps.ts';
import { LIST, listItem, PARA, PLAIN } from '../../test/rtf-builder.ts';

/** A line of space after the paragraph, and before it. */
const [AFTER, BEFORE] = ['\\sa240 ', '\\sb240 '];
/** The end of a paragraph's space. */
const NONE = '\\sa0\\sb0 ';
const BULLETS = `${LIST}${listItem(1, 0, '•', 'a')}${listItem(1, 0, '•', 'b')}${PLAIN}`;

/** What the project compiles to once a change came back, the file, and why a part stayed out. */
async function backOf(trip: Trip) {
  const { again, file, reasons } = await roundTrip(trip);
  return { again, file, why: reasons.flat().filter((reason) => reason !== undefined) };
}

describe('the empty lines around a paragraph that came', () => {
  it.each([
    ['right before the text after two', `One${PARA}${PARA}${PARA}two`, 'two', 'NEW\n\ntwo'],
    [
      'right before the text after three',
      `One${PARA}${PARA}${PARA}${PARA}two`,
      'two',
      'NEW\n\ntwo',
    ],
    [
      'in the middle of three',
      `One${PARA}${PARA}${PARA}${PARA}two`,
      'One\n\n\n',
      'One\n\n\nNEW\n\n',
    ],
    ['more than the item had', `One${PARA}${PARA}two`, 'two', 'NEW\n\n\ntwo'],
    ['before the empty lines that end the item', `One${PARA}${PARA}`, 'One', 'One\n\nNEW'],
    ['at the start of the item', `One${PARA}${PARA}two`, 'One', 'NEW\n\nOne'],
    ['more than the item had at its end', 'One', 'One', 'One\n\nNEW\n\n'],
    ['two paragraphs, each after two', `One${PARA}${PARA}two`, 'two', '\nN1\n\n\nN2\n\n\ntwo'],
  ])('are those of the file, %s', async (_place, text, was, put) => {
    const { again, file, why } = await backOf({ a: { text }, change: [was, put] });
    expect(why).toEqual([]);
    expect(again).toBe(file);
  });

  it('are those of the file, after a paragraph that changed', async () => {
    const text = `One${PARA}${PARA}${PARA}two`;
    const change: Trip['change'] = ['One\n\n\n', 'First\n\n\nNEW\n\n'];
    const { again, file, why } = await backOf({ a: { text }, change });
    expect(why).toEqual([]);
    expect(again).toBe(file);
  });

  it.each([
    [
      'after a list',
      `${BULLETS}<$Scr_Ps::0>\\pard${BEFORE}Meth${PARA}<!$Scr_Ps::0>\\pard${AFTER}end`,
      '* b\n',
      '* b\n\nNEW\n',
    ],
    [
      'after one with space on both sides',
      `${AFTER}${BEFORE}One${PARA}${NONE}two`,
      'One\n',
      'One\n\nNEW\n',
    ],
    ['between two with space', `${AFTER}One${PARA}${NONE}${BEFORE}two`, 'One\n', 'One\n\nNEW\n'],
    ['between two with none', `One${PARA}${PARA}two${PARA}${AFTER}end`, 'two', 'NEW\n\ntwo'],
  ])(
    'are those of the file where the paragraphs have space, %s',
    async (_place, text, was, put) => {
      const styles = text.includes('Scr_Ps') ? [STYLES.heading] : [];
      const trip: Trip = { a: { text, styles }, fixture: { format: spaced }, change: [was, put] };
      const { again, file, why } = await backOf(trip);
      expect(why).toEqual([]);
      expect(again).toBe(file);
    },
  );
});

describe('rawIn', () => {
  it('takes the lines beside raw markup from the blocks that are in the file', () => {
    const file = 'a\n<p>b</p>\n\nc';
    const part = { kind: 'text', item: 'A' } as const;
    const changes = [
      { part, was: { start: 0, end: 8 } },
      { part, now: { start: 2, end: 10 }, at: 8 },
    ];
    expect(rawIn(file, changes, 1)).toEqual([
      { first: 0, count: 1, before: 0, after: undefined, was: undefined },
    ]);
  });
});
