import { describe, expect, it } from 'vite-plus/test';
import { bare, roundTrip } from '../../test/round-trip.ts';
import type { Trip } from '../../test/round-trip.ts';
import { BULLET, listItem, PLAIN } from '../../test/rtf-builder.ts';
import type { Scrformat } from './scrformat.ts';

/** A list of two items. */
const TWO_ITEMS = `${listItem(1, 0, BULLET, 'two')}${listItem(1, 0, BULLET, 'three')}${PLAIN}`;

/** Bare sections of untitled items, with a single return between two of them. */
function single(format: Scrformat) {
  bare(format);
  format.separatorSettings.textSeparators.between = { type: 'Single', text: '' };
}

/** A paragraph before a section that starts with this text, with the paragraph rewritten. */
const rewritten = (b: string, change: Trip['change']) =>
  roundTrip({
    a: { title: '', text: 'One' },
    b: { title: '', text: b },
    fixture: { format: single },
    change,
  });

describe('a paragraph before a single return', () => {
  it('takes an edit where the next section starts with a list', async () => {
    const trip = await rewritten(TWO_ITEMS, ['One', 'Uno, all new']);
    expect(trip.compiled).toMatch(/^One {2}\n\n\S\s+two\n/);
    expect(trip.text).toEqual(['Uno, all new']);
    expect(trip.beta).toEqual(['two', 'three']);
    expect(trip.again).toBe(trip.file);
  });

  it('takes an edit where the next section starts with a paragraph', async () => {
    const trip = await rewritten('two', ['One', 'Uno, all new']);
    expect(trip.compiled).toBe('One  \ntwo');
    expect(trip.text).toEqual(['Uno, all new']);
    expect(trip.again).toBe(trip.file);
  });
});
