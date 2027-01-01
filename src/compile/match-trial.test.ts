import { describe, expect, it } from 'vite-plus/test';
import { MatchTrial } from './match-trial.ts';
import { regExpTree } from './regexp-tree.ts';

/** The steps of a pattern on a text, up to a million of them. */
const stepsOf = (source: string, text: string, flags = 'v') =>
  new MatchTrial(regExpTree(source), flags).count(text, 1_000_000);

/** A search that never ends, for a pattern that comes to it. */
const ENDLESS = '(?:a+)+$';
const LETTERS = 'a'.repeat(40);

/**
 * Whether a pattern matches at a text's start, as the trial sees it. A match comes to a search that
 * never ends, so its steps go over the limit.
 */
const matches = (source: string, text: string, flags = 'v') =>
  stepsOf(`^(?:${source});${ENDLESS}`, `${text};${LETTERS}!`, flags) === undefined;

/** How many steps a reference to a group of some letters takes, past those of the group. */
const compared = (length: number) =>
  stepsOf(`^(a{${length}})\\1$`, 'a'.repeat(2 * length))! -
  stepsOf(`^(a{${length}})a*$`, 'a'.repeat(length))!;

describe('MatchTrial', () => {
  it.each([
    ['(a)\\1', 'aa', 'v'],
    ['(a)\\1', 'aA', 'iv'],
    ['(\u{17f})\\1', '\u{17f}s', 'iv'],
    ['(?:(a)|b)*\\1b', 'abb', 'v'],
    ['(a\\1)', 'a', 'v'],
    ['a*?b', 'aab', 'v'],
    ['(?:a|b){2,3}?', 'aba', 'v'],
    ['(?:a?){2}b', 'b', 'v'],
    ['(?:a{2}){2}', 'aaaa', 'v'],
    ['(?=(a+))\\1b', 'aab', 'v'],
    ['(?!b)a', 'a', 'v'],
    ['(?!(a)b)a\\1c', 'ac', 'v'],
    ['aab(?<=(a)\\1b)', 'aab', 'v'],
    ['aab(?<=\\1(a)b)', 'aab', 'v'],
    ['a😀(?<=a[^])', 'a😀', 'v'],
    ['(?:(?=(a+))\\1)b', 'aab', 'v'],
  ])('matches %s in %s, as JavaScript does', (source, text, flags) => {
    expect(new RegExp(`^(?:${source})$`, flags).test(text)).toBe(true);
    expect(matches(source, text, flags)).toBe(true);
  });

  it.each([
    ['(a)\\1', 'aA', 'v'],
    ['(ab)\\1', 'aba', 'iv'],
    ['(?:(a)|b)*\\1b', 'aba', 'v'],
    ['(?:){2}b', 'a', 'v'],
    ['(?!a)a', 'a', 'v'],
    ['(?=b)a', 'a', 'v'],
    ['(?:(?=(a+))\\1)ab', 'aab', 'v'],
    ['(?:(?=(a+))\\1)b', 'b', 'v'],
    ['b(?<=(a)\\1b)', 'b', 'v'],
    ['ab(?<=\\1(a)b)', 'ab', 'v'],
    ['a(?<=b)', 'a', 'v'],
  ])('does not match %s in %s, as JavaScript does not', (source, text, flags) => {
    expect(new RegExp(`^(?:${source})$`, flags).test(text)).toBe(false);
    expect(matches(source, text, flags)).toBe(false);
  });

  it('counts the text that a reference compares', () => {
    expect(compared(40) - compared(10)).toBeGreaterThanOrEqual(30);
  });
});
