import { describe, expect, it } from 'vite-plus/test';
import type { ChangeSet, ItemBack } from '../compile/change-set.ts';
import { withWrittenTitles, writtenTitle } from './written-titles.ts';

describe('writtenTitle', () => {
  it.each([
    ['a word after a placeholder', 'Part <$n> one', 'Part 1 one', 'Part 1 two', 'Part <$n> two'],
    ['a word before a placeholder', 'Part <$n> one', 'Part 1 one', 'Book 1 one', 'Book <$n> one'],
    ['a new word', 'Part <$n>', 'Part 1', 'Part 1 now', 'Part <$n> now'],
  ])('keeps the placeholder beside %s', (_, title, compiled, now, written) => {
    expect(writtenTitle(title, compiled, now)).toBe(written);
  });

  it.each([
    ['the title has no placeholder', 'Part one', 'Part one', 'Part two'],
    ['the compiled title is not the title', 'Part <$n> one', 'PART 1 ONE', 'PART 1 TWO'],
    ['the change takes in part of a value', 'Part <$n> one', 'Part 12 one', 'Part 13 one'],
    ['the change takes in a whole value', 'Part <$n> one', 'Part 1 one', 'Part two'],
    ['a value with no text stands where the change starts', 'A <$x>one', 'A one', 'A two'],
    ['a value with no text stands where the change ends', 'A one<$x> b', 'A one b', 'A two b'],
    ['the change cuts a value of two words', 'Part <$n> one', 'Part 1 2 one', 'Part 1 3 one'],
  ])('gives none where %s', (_, title, compiled, now) => {
    expect(writtenTitle(title, compiled, now)).toBeUndefined();
  });
});

/** A change set with these items' edits alone. */
const withItems = (items: ItemBack[]): ChangeSet => ({
  was: [],
  files: [],
  items,
  documents: [],
  ties: [],
  unsureMoves: [],
  unsureWords: [],
  sections: [],
  unsureLinks: [],
  unsureHeadings: [],
  unsureComments: [],
  moved: [],
  newFiles: [],
  gone: [],
  now: { items: new Map(), texts: new Map(), compiled: new Map() },
});

describe('withWrittenTitles', () => {
  it('writes each title that it can as the project writes it, and leaves the rest', () => {
    const items = new Map([
      ['A', { title: 'Part <$n> one' }],
      ['B', { title: undefined }],
      ['C', { title: 'Part <$n> one' }],
    ]);
    const titles = new Map([
      ['A', 'Part 1 one'],
      ['B', 'Plain'],
      ['C', 'Part 1 one'],
    ]);
    const backs: ItemBack[] = [
      { item: 'A', file: 'a.md', title: { title: 'Part 1 two' } },
      { item: 'B', file: 'a.md', title: { title: 'New' } },
      { item: 'C', file: 'a.md', title: { title: 'Part <$n> one', conflict: 'Part 1 two' } },
      { item: 'D', file: 'a.md', title: { title: 'Other' } },
      { item: 'A', file: 'a.md' },
    ];
    expect(withWrittenTitles(withItems(backs), items, titles).items).toEqual([
      { item: 'A', file: 'a.md', title: { title: 'Part <$n> two' } },
      ...backs.slice(1),
    ]);
  });
});
