import { describe, expect, it } from 'vite-plus/test';
import { bare, roundTrip } from '../../test/round-trip.ts';
import { STYLES } from '../../test/fixture.ts';
import { LIST, PARA, listItem } from '../../test/rtf-builder.ts';
import type { Scrformat } from './scrformat.ts';

/** Bare sections, whose Emphasis style writes `*` before and after its run, as GitHub's does. */
function emphasized(format: Scrformat) {
  bare(format);
  format.styles = [
    ...format.styles!,
    { name: 'Emphasis', id: 'F-EMPHASIS', type: 'Char', prefix: '*', suffix: '*' },
  ];
}

/** A paragraph in the project's Bullet List style. */
const bulleted = (text: string) => listItem(1, 0, '•', `<$Scr_Ps::0>${text}<!$Scr_Ps::0>`);

/** Item A: a paragraph, then a list of two items in the Bullet List style. */
const a = {
  text: `Intro${PARA}${PARA}${LIST}${bulleted('one')}${bulleted('two')}`,
  styles: [STYLES.bullets],
};

const fixture = {
  format: emphasized,
  styles: [{ name: 'Emphasis', id: 'S-EMPHASIS', type: 'Char' as const }],
};

/** A formatter after Write, which marks each item of a bullet list with `-`. */
const dashed = (written: string) => written.replaceAll('\n* ', '\n- ');

describe('a word change in a list', () => {
  it.each([
    ['*', undefined],
    ['-', dashed],
  ])('comes back, in a list that the compile writes with %s marks', async (mark, pipe) => {
    const trip = await roundTrip({
      a,
      fixture,
      ...(pipe === undefined ? {} : { pipe }),
      change: [`${mark} one\n${mark} two\n`, `${mark} one\n${mark} two now\n`],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.text).toEqual(['Intro', '', 'one', 'two now']);
    expect(trip.styles).toEqual([undefined, undefined, 'Bullet List', 'Bullet List']);
    expect(trip.beta).toEqual(['Bee text']);
    expect(trip.again).toBe(trip.file);
  });
});

describe('a run in a character style that starts a paragraph', () => {
  it('keeps its style where its text writes what a bullet mark does', async () => {
    const trip = await roundTrip({
      a: { text: '<$Scr_Cs::0> lead<!$Scr_Cs::0> rest of words', styles: ['S-EMPHASIS'] },
      fixture,
      change: ['* lead* rest of words', '* lead* rest of text'],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.text).toEqual([' lead rest of text']);
    expect(trip.again).toBe(trip.file);
  });
});
