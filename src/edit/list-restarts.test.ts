/** Items that come to start a list of their own. */
import { describe, expect, it } from 'vite-plus/test';
import type { ListShape } from './edit-lists.ts';
import { listRestarts } from './list-restarts.ts';

const item = (level = 0, more: Partial<ListShape> = {}) => ({
  list: { ordered: true, level, ...more },
});
const TEXT = {};

describe('an item whose list started at another number', () => {
  const [second, third] = [item(0, { start: 2 }), item()];
  const before = [item(), TEXT, second, third];

  it('starts from 1 once text stands before it', () => {
    const now = item();
    expect(listRestarts(before, [item(), TEXT, TEXT, now])(third, now)).toBe(true);
  });

  it.each([
    ['goes on in its list', [item(0, { start: 2 }), item()]],
    ['says its number', [TEXT, item(0, { start: 2 })]],
    ['has a bullet now', [TEXT, item(0, { ordered: false })]],
    ['is no item now', [TEXT]],
  ])('does not where it %s', (_what, after) => {
    expect(listRestarts(before, after)(third, after.at(-1)!)).toBe(false);
  });

  it('does not where it started the list itself, or was no item', () => {
    const now = item();
    const restarts = listRestarts(before, [TEXT, now]);
    expect(restarts(second, now)).toBe(false);
    expect(restarts(TEXT, now)).toBe(false);
  });
});

describe('an item whose list started at 1', () => {
  it('needs no restart, also under another item', () => {
    const [one, under, two] = [item(), item(1), item()];
    const now = item();
    const restarts = listRestarts([one, under, two], [TEXT, now]);
    expect(restarts(two, now)).toBe(false);
    expect(restarts(under, now)).toBe(false);
  });
});
