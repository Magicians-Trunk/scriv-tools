import { describe, expect, it } from 'vite-plus/test';
import { readIcuPattern } from './icu-pattern.ts';
import { patternRegExp } from './icu-regexp.ts';
import { Runs } from './match-bound.ts';
import { MatchSteps } from './match-steps.ts';
import { regExpsOf } from './regexps-of.ts';

const LETTERS = 'a'.repeat(40);

const LIMIT = 1_000_000;

/** Whether the matches of a pattern take more than a million steps in a text. */
const isLong = (pattern: RegExp, text: string) =>
  new MatchSteps(pattern).count(text, LIMIT).steps === undefined;

describe('MatchSteps', () => {
  it.each([
    [/(a+)+$/gv, `${LETTERS}!`],
    [/(a*)*$/gv, `${LETTERS}!`],
    [/(a*?)*?$/gv, `${LETTERS}!`],
    [/(?:a|aa)+$/gv, `${LETTERS}!`],
    [/(?:a|a){30}b/gv, LETTERS],
    [/(?:a?){30}a{30}b/gv, LETTERS],
    [/(?:a{1,3}){2,}$/gv, `${LETTERS}!`],
    [/(?:\u{61}|[a[b]]|\x61)+$/gv, `${LETTERS}!`],
    [/x|(?=(a+)+$)a/gv, `${LETTERS}!`],
    [/(?<=^(?:a|a)+)b/gv, `!${LETTERS}b`],
    [/(a+)+\1$/gv, `${LETTERS}!`],
    [/(b*)\1(a+)+$/gv, `${LETTERS}!`],
    [/(b*)(?=\1)(a+)+$/gv, `${LETTERS}!`],
    [/(?:(b)|a)(?:\1)(a+)+$/giv, `${LETTERS}!`],
    [/(b*)(?:(?=(a))\1)(a+)+$/gv, `${LETTERS}!`],
    [/(a*)\1b/gv, 'a'.repeat(1000)],
    [/(.*)(.*)(.*)(.*)x/gv, 'word '.repeat(100)],
  ])('refuses %s, which goes back over each of its choices', (pattern, text) => {
    expect(isLong(pattern, text)).toBe(true);
  });

  it.each([
    [/\w+\s+\w+/gv, 'two words '.repeat(1000)],
    [/(?:\w+ )+two/gv, 'two words '.repeat(1000)],
    [/(?:a+)+/gv, LETTERS],
    [/(?:a|b)*?c/gv, `${'ab'.repeat(20)}c`],
    [/(?:(?=(a+))\1)+$/gv, `${LETTERS}!`],
    [/(?:(?!c)[^])*c/gv, 'ab c '.repeat(20)],
    [/(?<=\bé*(?:a|😀)+)(?:b|c)+/gv, 'aéa😀b '.repeat(20)],
    [/(?:x*)*/gv, LETTERS],
    [/(\w)\1/gv, 'aa bb '.repeat(1000)],
    [/(?:a|b){0,3}$/gv, 'ab'.repeat(200)],
    [/^$/gv, ''],
  ])('takes %s, whose choices end soon', (pattern, text) => {
    expect(isLong(pattern, text)).toBe(false);
  });

  it('tries a pattern with more parts than it counts, or too many for the text', () => {
    expect(isLong(/(?:(?:(?:a|b){20}){20}){20}/gv, LETTERS)).toBe(false);
    expect(isLong(/(?:(?:(?:a|a){20}){20}){20}b/gv, 'a'.repeat(9000))).toBe(true);
    expect(isLong(/(?:(?:a|b){30}){30}/gv, 'ab'.repeat(20_000))).toBe(false);
    expect(isLong(/(?:(?:a|a){30}){30}b/gv, 'a'.repeat(40_000))).toBe(true);
  });

  it('takes a repeated word in a long text, and its own letter case where the pattern ignores it', () => {
    const { source } = patternRegExp(readIcuPattern('\\b(\\w+)(\\s+\\1)+\\b', false), '');
    const text = 'one two two Two three '.repeat(6000);
    const count = (flags: string) => new MatchSteps(new RegExp(source, flags)).count(text, 1e8);
    const [exact, any] = [count('gv').steps!, count('giv').steps!];
    expect(exact).toBeGreaterThan(text.length);
    expect(any).not.toBe(exact);
  });

  it('counts what each match takes, from the end of the one before', () => {
    const steps = new MatchSteps(/(?:a|b)+/gv);
    expect(steps.count('ab'.repeat(500), 20_000).steps).toBeLessThan(20_000);
    expect(steps.count('ab'.repeat(500), 1000).steps).toBeUndefined();
  });

  it('counts every outcome where a trial goes back over many of them', () => {
    const { steps } = new MatchSteps(/[^\n]*x/gv).count('a'.repeat(3000), 1e8);
    expect(steps).toBeGreaterThan(3000 ** 2 / 2);
  });

  it.each([
    [/(?:a|(b)|)c/gv, 'aabbcc'],
    [/(?<=a|b*)c?/gv, 'aabbcc'],
    [/(?:(a)|b)?(?=c)c*/gv, 'aabbcc'],
    [/\bword/gv, 'a word, words'],
    [/(a)?\1b/gv, 'aab b'],
    [/zebra/gv, 'none of it here'],
    [/(?:a+)+z/gv, 'none'],
    [/[ab]+c/gv, 'abababc'],
    [/(\w+)\b\s+(?:--|x)?\s*$/gv, 'some words -- and more'],
    [/(?:a+)b*/gv, 'aab aab'],
    [/(?:(?=(a+))\1)b/gv, 'aab aab'],
  ])('gives %s a bound over its steps', (pattern, text) => {
    const steps = new MatchSteps(pattern);
    const most = steps.atMost(new Runs(text, steps.flags));
    expect(most * 8).toBeGreaterThan(steps.count(text, 1e6).steps!);
  });
});

/** The bound of a pattern for each character of a text. */
function boundOf(pattern: RegExp, text: string): number {
  const steps = new MatchSteps(pattern);
  return steps.atMost(new Runs(text, steps.flags)) / text.length;
}

describe('the bound of a pattern', () => {
  it('is close where what follows a repeat can not start with what the repeat takes', () => {
    const text = 'some longer words -- and more. '.repeat(100);
    expect(boundOf(/(\w+)\s+--\s+(\w+)/gv, text)).toBeLessThan(64);
    expect(boundOf(/(\w+)\w+--\s+(\w+)/gv, text)).toBeGreaterThan(64);
  });
});

describe('regExpsOf', () => {
  it('stops on a text that the pattern takes too long on, and on no other', () => {
    const regExpFor = regExpsOf(readIcuPattern('(a+)+$', false));
    expect('aaa'.replace(regExpFor('aaa'), 'b')).toBe('b');
    expect(() => regExpFor(`${LETTERS}!`)).toThrow('a repeat that takes too many steps to match');
    expect('aa'.replace(regExpFor('aa'), 'b')).toBe('b');
  });
});
