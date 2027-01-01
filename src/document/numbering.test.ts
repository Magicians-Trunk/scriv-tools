import { describe, expect, it } from 'vite-plus/test';
import type { BinderItem } from '../binder/binder-item.ts';
import { ALPHABET_LETTERS, hierarchicalNumbers } from './numbering.ts';

/** An item of the binder, by its ID. */
const item = (id: string): BinderItem => ({
  id,
  type: 'Text',
  created: '',
  modified: '',
  keywords: [],
  bookmarks: [],
  children: [],
});

/** One more item at a level than the alphabet has letters, each numbered by `kind`. */
const pastZ = (kind: string, level: number) =>
  Array.from({ length: ALPHABET_LETTERS + 1 }, (_, at) => ({ item: item(`I${at}`), level, kind }));

describe('hierarchicalNumbers', () => {
  it('numbers by letter up to z', () => {
    expect(hierarchicalNumbers(pastZ('ahn', 1).slice(0, ALPHABET_LETTERS)).get('I25')).toBe('z');
  });

  it('repeats the letter past z, as Scrivener does', () => {
    const last = `I${ALPHABET_LETTERS}`;
    expect(hierarchicalNumbers(pastZ('ahn', 1)).get(last)).toBe('aa');
    expect(hierarchicalNumbers(pastZ('AHN', 1)).get(last)).toBe('AA');
    expect(hierarchicalNumbers(pastZ('aon', 2)).get(last)).toBe('AA');
  });
});

/** The number of an item at the end of a branch, where each level holds one item before it. */
function deepest(kind: string, levels: number): string | undefined {
  const entries = Array.from({ length: levels }, (_, at) => [
    { item: item(`B${at}`), level: at + 1, kind },
    { item: item(`I${at}`), level: at + 1, kind },
  ]).flat();
  return hierarchicalNumbers(entries).get(`I${levels - 1}`);
}

/** An item numbered by `<$hn>`, which can restart the numbers. */
const numberedAt = (id: string, level: number, restarts?: true) => ({
  item: item(id),
  level,
  kind: 'hn',
  ...(restarts ? { restarts } : {}),
});

describe('a hierarchical number', () => {
  it('is in the outline style of its own level', () => {
    const levels = [1, 2, 3, 4, 5, 6, 7].map((level) => deepest('aon', level));
    expect(levels).toEqual(['II', 'B', '2', 'b', 'ii', '2', 'b']);
    expect(deepest('aon', 8)).toBeUndefined();
  });

  it('starts with a capital letter with AHN', () => {
    expect(deepest('AHN', 2)).toBe('B.2');
  });

  it('leaves out the levels that hn_levelN names', () => {
    expect(deepest('hn_level2', 4)).toBe('2.2');
    expect(deepest('hn_level2', 2)).toBe('');
  });

  it('starts again at an item that restarts the numbers, at the first level only', () => {
    const numbers = hierarchicalNumbers([
      numberedAt('A', 1),
      numberedAt('B', 1, true),
      numberedAt('C', 2),
      numberedAt('D', 1),
    ]);
    expect([...numbers.values()]).toEqual(['1', '1', '1.1', '2']);
    const below = hierarchicalNumbers([
      numberedAt('A', 1),
      numberedAt('B', 2),
      numberedAt('C', 2, true),
    ]);
    expect(below.get('C')).toBe('1.2');
  });
});
