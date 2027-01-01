import { describe, expect, it } from 'vite-plus/test';
import { matcher } from './replace-matches.ts';

/** The matches of a replace of `search` by `by` in `text`, matched by `operator`. */
const matches = (
  operator: string,
  search: string,
  by: string,
  text: string,
  ignoreDiacritics = false,
) =>
  matcher({
    settings: { operator, type: 'Content', search, caseSensitive: false, ignoreDiacritics },
    with: by,
    affect: ['Text'],
  })(text);

describe('matcher', () => {
  it('finds a phrase wherever it is, and whole words only as whole words', () => {
    expect(matches('Any', 'cat', 'dog', 'Cat category')).toEqual([
      { from: 0, to: 3, text: 'dog' },
      { from: 4, to: 7, text: 'dog' },
    ]);
    expect(matches('WholeWord', 'cat', 'dog', 'Cat category')).toEqual([
      { from: 0, to: 3, text: 'dog' },
    ]);
  });

  it('takes the accents after a word as a part of it, unless the search ignores accents', () => {
    const text = 'cafe\u0301 cafe\u0301s cafe';
    const last = { from: 13, to: 17, text: 'bar' };
    expect(matches('WholeWord', 'cafe', 'bar', text)).toEqual([last]);
    expect(matches('WholeWord', 'cafe', 'bar', text, true)).toEqual([
      { from: 0, to: 4, text: 'bar' },
      last,
    ]);
  });

  it("puts in a regular expression's groups by number and name, and passes over empty matches", () => {
    const by = '$<first> $1 ($&) $3 $<none> $$ $12';
    expect(matches('RegEx', String.raw`(\w+), (?<first>\w+)|x*`, by, 'Smith, Ann')).toEqual([
      { from: 0, to: 10, text: 'Ann Smith (Smith, Ann) $3 $<none> $ Smith2' },
    ]);
  });

  it.each(['$1', '$<x>'])('names a group that %s cannot give', (by) => {
    expect(() => matches('RegEx', '(?:(?<x>a)|b)+', by, 'ab')).toThrow(
      'Group x of the regular expression repeats, and can be without text.',
    );
    expect(() => matches('RegEx', '(?:(a)|b)+', '$1', 'ab')).toThrow('Group 1 of the regular');
  });

  it('puts nothing for a group that matched nothing', () => {
    expect(matches('RegEx', 'a(x)?b', '[$1]', 'ab')).toEqual([{ from: 0, to: 2, text: '[]' }]);
  });
});
