import { describe, expect, it } from 'vite-plus/test';
import { readIcuPattern } from './icu-pattern.ts';
import { patternRegExp } from './icu-regexp.ts';

/** Every match of an ICU pattern in `text`, as JavaScript finds them. */
const matches = (pattern: string, text: string, flags = 'g') =>
  [...text.matchAll(patternRegExp(readIcuPattern(pattern, flags.includes('i')), text))].map(
    ([match]) => match,
  );

/** The text each of ICU's groups captured in the first match. */
function captured(pattern: string, text: string) {
  const read = readIcuPattern(pattern, false);
  const match = patternRegExp(read, text).exec(text)!;
  const { groups } = read;
  return groups.map((group) => match[group]);
}

/** Where each match of an ICU pattern that matches no text starts, by default `(?w)\b`. */
const boundaries = (text: string, pattern = '(?w)\\b') =>
  [...text.matchAll(patternRegExp(readIcuPattern(pattern, false), text))].map(({ index }) => index);

/** How long the source of the regular expression for a pattern that ignores case is. */
const sourceLength = (pattern: string) =>
  readIcuPattern(pattern, true)
    .source.map((part) => (typeof part === 'string' ? part : ''))
    .join('').length;

/** Sets inside each other, each one opened by `open`. */
const nested = (open: string, depth: number) => `${open.repeat(depth)}a${']'.repeat(depth)}`;

describe('readIcuPattern', () => {
  it.each([
    ['\\d+', 'a 12 ٣٤', ['12', '٣٤']],
    ['\\D', '1a', ['a']],
    ['\\w+', 'café naïve_1 -', ['café', 'naïve_1']],
    ['\\W', 'a-b', ['-']],
    ['\\s', 'a b\vc\u0085d\u001c', [' ', '\v', '\u0085']],
    ['\\S+', 'a b', ['a', 'b']],
    ['\\h', ' \t\n ', [' ', '\t', ' ']],
    ['\\H', ' a', ['a']],
    ['\\v', 'a\vb\u0085c d', ['\v', '\u0085']],
    ['\\V', '\na', ['a']],
    ['\\R', 'a\r\nb c', ['\r\n', ' ']],
    ['.', 'a\u0085\vb', ['a', 'b']],
    ['(?s).', 'a\r\n', ['a', '\r\n']],
    ['\\a\\e\\f\\n\\r\\t', '\u0007\u001b\f\n\r\t', ['\u0007\u001b\f\n\r\t']],
    ['\\cA\\ca', '\u0001\u0001', ['\u0001\u0001']],
    ['\\x41\\x{1F600}\\u0042\\U00000043', 'A😀BC', ['A😀BC']],
    ['\\0101\\07', 'A\u0007', ['A\u0007']],
    ['\\.\\*\\"\\-', '.*"-', ['.*"-']],
    ['\\Qa.b*\\E+', 'a.b**', ['a.b**']],
    ['\\Q(x', 'a(x', ['(x']],
    ['\\p{Lu}\\P{Lu}', 'Ab', ['Ab']],
    ['[\\d.]+', 'v1.2', ['1.2']],
    ['[^a-c\\s]', 'ab d', ['d']],
    ['[[a-b][x]]+', 'abxy', ['abx']],
    ['[a-]+', 'a-b', ['a-']],
    ['[\\x41-\\x43]+', 'ABCD', ['ABC']],
    ['[\\p{Nd}&x]+', '1&x', ['1&x']],
    ['a{2}b{1,}c{1,2}?', 'aabbcc', ['aabbc']],
    ['(?#a comment)b', 'ab', ['b']],
    ['a(?=b)|(?<=x)c|(?!y)z|(?<!q)w', 'ab xc z w', ['a', 'c', 'z', 'w']],
    ['(?x)[+ - 1]', 'a - 1', ['-', '1']],
    ['\\X', 'aιι', ['a', 'ι', 'ι']],
    ['(?i)\\bιx', 'a ΙX', ['ΙX']],
    ['x|(?<!q)w\\b', 'qw w wx', ['w', 'x']],
    ['x]', 'x]', ['x]']],
    ['^a|b$', 'ab ab', ['a', 'b']],
    ['$', 'a\r\n', ['', '']],
    ['$', 'a\nb', ['']],
    ['(?m)^a|b$', 'a\nb\nab', ['a', 'b', 'a', 'b']],
    ['(?m:^b)|^a', 'a\nb', ['a', 'b']],
    ['(?x) a b # one\n c [ d - f ]', 'abce', ['abce']],
    ['(?x)a{ 1 , 2 }? ( ?: b )', 'aab', ['aab']],
    ['(?x)\\ #', 'a #', [' ']],
    ['(?x)a#c\u0085b', 'ab', ['ab']],
    ['(?x)a#c\fb', 'ab', ['a']],
    ['(?x)[a#b\n]', 'ab#', ['a']],
    ['(?x)[ ^a]', 'ab', ['b']],
    ['(?x:a b)c d', 'abc d', ['abc d']],
    ['(?x)\\Q a\\E', 'x a', [' a']],
    ['(?w)a+', 'aa', ['aa']],
    ['\\Ga', 'aaba', ['a', 'a']],
    ['\\Ga*', 'aab', ['aa', '']],
    ['\\Ga|\\Gb', 'abxa', ['a', 'b']],
    ['\\Gx(?:a|b)', 'xbxax', ['xb', 'xa']],
    ['(?i)(?#a)\\Ga', 'AAb', ['A', 'A']],
    ['[[:alpha:]]+', 'ab1c', ['ab', 'c']],
    ['[:digit:]', 'a1', ['1']],
    ['[:alpha:]+', 'ab', ['ab']],
    ['[[:^alpha:]x]', 'a1x', ['1', 'x']],
    ['[:Punct:]', 'a!', ['!']],
    ['[[:xdigit:][:blank:]]+', 'ag\t1F', ['a', '\t1F']],
    ['[[:alnum:][:space:]]+', '-a1 \n-', ['a1 \n']],
    ['[[:cntrl:]]', 'a\u0007', ['\u0007']],
    ['[[:lower:][:upper:]]+', 'aB1', ['aB']],
    ['[[:graph:]]+', 'a! b', ['a!', 'b']],
    ['[[:print:]]+', 'a b\u0007c', ['a b', 'c']],
    ['[[:word:]]+', 'a_1.', ['a_1']],
    ['\\p{alpha}', 'a1', ['a']],
    ['\\P{Is_Alpha}', 'a1', ['1']],
    ['\\p{Is Alpha}', 'a1', ['a']],
    ['\\p{Isalpha}', 'a1', ['a']],
    ['\\p{IsLu}', 'aB', ['B']],
    ['[[:IsAlpha:]]', 'a1', ['a']],
    ['[[:Script=Greek:]]', 'aα', ['α']],
    ['[a-c d&&[bd]]', 'abcd', ['b', 'd']],
    ['[ad&&[bd]c]', 'abcd', ['d']],
    ['[a-d--b c]', 'abcd', ['a', 'd']],
    ['[a-d--b--c]', 'abcd', ['a', 'd']],
    ['[^a-d&&b]', 'abcde', ['a', 'c', 'd', 'e']],
    ['[\\w&&\\d]', 'a1', ['1']],
    ['[a-]', 'a-', ['a', '-']],
    ['[[a-z]-[aeiou]]', 'abe-', ['b']],
    ['[[a-z]&[aeiou]]', 'abe&', ['a', 'e']],
    ['[[a-z]-[:Lu:]]', 'aB-', ['a']],
    ['[\\p{Ll}-[b]x]', 'abx-', ['a', 'x']],
    ['[x[a-c]&[ab]y]', 'abcxy', ['a', 'b', 'y']],
    ['[[a-c]-[a]-[b]]', 'abc', ['c']],
    ['[[a-c]--[b]-[a]x]', 'abcx', ['a', 'c']],
    ['[[a-c]&[ab]--[a]]', 'abc', ['b']],
    ['[^[a-c]-[b]]', 'abcd', ['b', 'd']],
    ['(?x)[[a-c] - [b]]', 'abc-', ['a', 'c']],
    ['[[a-z]-x]', 'abx-', ['a', 'b', 'x', '-']],
    ['[[a-z]&\\p{Ll}]', 'aB&', ['a', '&']],
    ['[\\d-[5]]', '45-', ['4', '5', '-']],
    ['[x-[a]]', 'xa-', ['x', 'a', '-']],
    ['[[a-c]-]', 'ab-', ['a', 'b', '-']],
    ['(?m)^', 'a\r\nb', ['', '']],
    ['(?s)(?m)^.', 'a\r\nb', ['a', 'b']],
    ['(?m)^', '\r\n\r\nb', ['', '', '']],
    ['(?m)^', 'a\n\rb', ['', '', '']],
  ])('reads %s as ICU does', (pattern, text, expected) => {
    expect(matches(pattern, text)).toEqual(expected);
  });

  it('finds word boundaries as ICU does, passing over combining marks', () => {
    expect(matches('\\b\\w', 'café au')).toEqual(['c', 'a']);
    expect(matches('\\B\\w', 'ab')).toEqual(['b']);
    expect(matches('e\\b', 'é e')).toEqual(['e']);
  });

  it('finds word boundaries with the flag w as the ICU of macOS does', () => {
    expect(boundaries("can't 3.14 e.g.")).toEqual([0, 5, 6, 10, 11, 14, 15]);
    expect(boundaries('ภาษาไทยง่าย 日本語のテキスト')).toEqual([0, 4, 7, 11, 12, 15, 16, 20]);
    expect(boundaries('a:b')).toEqual([0, 1, 2, 3]);
    expect(boundaries('🇺🇸🇫🇷x')).toEqual([0, 4, 8, 9]);
    expect(boundaries('')).toEqual([0]);
    expect(boundaries('ab cd', '(?w)\\B')).toEqual([1, 4]);
  });

  it('reads \\b with the flag w only where the flag is on', () => {
    expect(matches('(?w:x\\b)|y\\b', "x'y")).toEqual(['y']);
    expect(matches('x\\b', "x'y")).toEqual(['x']);
    expect(matches('(?w)\\Ga\\b', 'a a')).toEqual(['a']);
  });

  it('finds word boundaries with the flag w around a lone half of a surrogate pair', () => {
    expect(boundaries('a\uDC00b')).toEqual([0, 1, 2, 3]);
    expect(boundaries('\uDC00ab')).toEqual([0, 1, 3]);
  });

  it('reads \\A, \\z and \\Z as the start and end of the text', () => {
    expect(matches('\\Aa', 'aa')).toEqual(['a']);
    expect(matches('a\\z', 'aa\n')).toEqual([]);
    expect(matches('a\\Z', 'aa\r\n')).toEqual(['a']);
    expect(matches('\\Z', 'a\r\n').length).toBe(2);
  });

  it('applies flags to the rest of their group, across alternatives, or to what they hold', () => {
    expect(matches('a(?i)b|c', 'aB C')).toEqual(['aB', 'C']);
    expect(matches('(x(?i)y)Y', 'xYY xyy')).toEqual(['xYY']);
    expect(matches('(?i:a)A', 'aA AA aa')).toEqual(['aA', 'AA']);
    expect(matches('(?-i)a', 'Aa', 'gi')).toEqual(['a']);
    expect(matches('(?-i:a)b', 'aB AB', 'gi')).toEqual(['aB']);
    expect(matches('(?s:.)(?-s).', 'a\nb\n')).toEqual(['\nb']);
  });

  it('matches a literal string that ignores case by full case folding, as ICU does', () => {
    expect(matches('ss', 'ß ẞ SS s', 'gi')).toEqual(['ß', 'ẞ', 'SS']);
    expect(matches('ß', 'ss SS ß ẞ', 'gi')).toEqual(['ss', 'SS', 'ß', 'ẞ']);
    expect(matches('fussball', 'FUẞBALL Fußball', 'gi')).toEqual(['FUẞBALL', 'Fußball']);
    expect(matches('\\Qß\\E\\x{DF}', 'ssss', 'gi')).toEqual(['ssss']);
    expect(matches('ß+', 'ssss', 'gi')).toEqual(['ssss']);
    expect(matches('(?i)ss', 'ß')).toEqual(['ß']);
    expect(matches('(?i:ß)ss', 'SSss ssß')).toEqual(['SSss']);
    expect(matches('ss', 'ß ss')).toEqual(['ss']);
    expect(matches('(?-i)ss', 'ß', 'gi')).toEqual([]);
  });

  it('matches ligatures and forms that fold to three characters, as ICU does', () => {
    expect(matches('ᾷ', 'ᾶι', 'gi')).toEqual(['ᾶι']);
    expect(matches('ffi', 'ﬀi fﬁ', 'gi')).toEqual(['ﬀi', 'fﬁ']);
    expect(matches('fi', 'ﬁ', 'gi')).toEqual(['ﬁ']);
  });

  it('never ends a match inside a character whose folded form is longer', () => {
    expect(matches('sx', 'ßx', 'gi')).toEqual([]);
    expect(matches('ss', 'ßs', 'gi')).toEqual(['ß']);
  });

  it('keeps the pattern of a long literal string small', () => {
    expect(sourceLength('st'.repeat(40))).toBeLessThanOrEqual(1000);
    expect(sourceLength('s'.repeat(40))).toBeLessThan(6000);
  });

  it('compares a set, or parts the pattern writes apart, one character at a time', () => {
    expect(matches('s+', 'ß', 'gi')).toEqual([]);
    expect(matches('ss+', 'ß', 'gi')).toEqual([]);
    expect(matches('[s]s', 'ß', 'gi')).toEqual([]);
    expect(matches('s(?:s)', 'ß', 'gi')).toEqual([]);
    expect(matches('[ß]', 'ss ß', 'gi')).toEqual(['ß']);
  });

  it('never backtracks into an atomic group or a possessive quantifier', () => {
    expect(matches('(?>a+)a', 'aaa')).toEqual([]);
    expect(matches('a++a', 'aaa')).toEqual([]);
    expect(matches('a*+b', 'aab')).toEqual(['aab']);
    expect(matches('(?>ab)+', 'ababx')).toEqual(['abab']);
    expect(matches('[ab]{1,2}+c', 'abc')).toEqual(['abc']);
  });

  it.each([
    '\\p{isalpha}',
    '\\p{is_alpha}',
    '\\p{ISALPHA}',
    '[[:isalpha:]]',
    '\\p{IsIsAlpha}',
    '\\p{ Is Alpha}',
    '\\p{IsScript=Greek}',
  ])('refuses %s, whose Is ICU does not take', (pattern) => {
    expect(() => readIcuPattern(pattern, false)).toThrow(
      /^the property name ".+", which scriv-tools does not know$/,
    );
  });

  it('says whether a pattern starts at \\G in a field of its own, apart from its flags', () => {
    expect(readIcuPattern('\\Ga', false)).toMatchObject({ fromLastMatch: true, flags: 'v' });
    expect(readIcuPattern('a', true)).toMatchObject({ fromLastMatch: false, flags: 'iv' });
  });

  it('reads \\X as one grapheme cluster, from where it starts, as ICU does', () => {
    const text = 'e\u0301x\r\n🇦🇧🇨\u1100\u1161\u11a8\uac00\u11a8';
    expect(matches('\\X', text)).toEqual([
      'e\u0301',
      'x',
      '\r\n',
      '🇦🇧',
      '🇨',
      '\u1100\u1161\u11a8',
      '\uac00\u11a8',
    ]);
    expect(matches('\\X', 'क्षि👩\u200d💻!')).toEqual(['क्षि', '👩\u200d💻', '!']);
    expect(matches('\u0600\\X|a\\X', '\u0600a a\u0301\u0301b')).toEqual([
      '\u0600a',
      'a\u0301\u0301',
    ]);
    expect(matches('.\\X', '🇦🇧🇨🇩')).toEqual(['🇦🇧', '🇨🇩']);
  });

  // Each row holds what NSRegularExpression of macOS finds, the engine that Scrivener uses.
  it.each([
    ['[]a]+', 'x]a', [']a']],
    ['[^]a]', ']ab', ['b']],
    ['[]]', 'a]', [']']],
    ['[]-a]+', ']^a_b', [']^a_']],
    ['[a&&[]a]]', ']a', ['a']],
    ['[\\Qa-c\\E]', 'a-bc', ['a', '-', 'c']],
    ['[\\Qa]\\E-z]+', ']amz!', [']amz']],
    ['[^\\Q^\\E]', '^a', ['a']],
    ['[x\\Q\\E]', 'xQ', ['x']],
    ['\\i\\y\\é', 'iyé', ['iyé']],
    ['\\E', 'E', ['E']],
    ['[\\b\\X]+', 'abX', ['bX']],
    ['\\p{Greek}', 'aα', ['α']],
    ['\\P{greek}', 'aα', ['a']],
    ['[[:Greek:]]', 'aα', ['α']],
    ['\\p{script=greek}', 'aα', ['α']],
    ['\\p{letter}', '1a', ['a']],
    ['\\p{lu}', 'aB', ['B']],
    ['\\p{Uppercase Letter}', 'aB', ['B']],
    ['(?d).', '\n\r\u0085a', ['\r', '\u0085', 'a']],
    ['(?d)a$', 'a\r', []],
    ['(?d)a$', 'a\n', ['a']],
    ['(?d)a\\Z', 'a\r', ['a']],
    ['(?dm)^.', 'ab\rc\nd\n', ['a', 'd']],
    ['(?dm).$', 'a\rb\nc', ['b', 'c']],
    ['(?ds).', '\r\n', ['\r\n']],
    ['(?d-d)a$', 'a\r', ['a']],
    ['(?u)É', 'éÉ', ['É']],
    ['(?u-u:a)', 'a', ['a']],
    ['(?dm)^', 'a\nb\n', ['', '', '']],
    ['(?dm)^$', 'a\nb\n', ['']],
    ['(?dm)^.*$', 'a\r\nb\n', ['a\r', 'b', '']],
    ['(?i-i)A', 'aA', ['A']],
    ['(?i-i:A)', 'aA', ['A']],
    ['(?dms).$', 'a\r\nb\n', ['b', '\n']],
    ['(?s).\\n', 'a\r\n', []],
    ['\\R\\n', 'a\r\n', []],
    ['\\X\\n', 'a\r\n', []],
    ['(?s).{2}', 'a\r\nb', ['a\r\n']],
    ['(?i)\\p{ASCII}', 'ſé', ['ſ']],
    ['(?i)\\P{ASCII}', 'ſé', ['é']],
    ['(?i)[\\p{L}--a]+', 'abA1', ['abA']],
    ['(?i)[^\\p{L}--a]+', 'abA1', ['1']],
    ['(?i)[a-z--[aeiou]]+', 'abECd', ['b', 'Cd']],
    ['(?i)[[\\p{L}--k]&&[k-m]]', 'jkK', ['k', 'K']],
    ['(?i)[[a--A]b--B]+', 'aAbBc', ['aAbB']],
    ['(?i)[İ]', 'İ i\u0307 i', ['İ', 'i\u0307']],
    ['(?i)[ʼ]n', 'ŉ ʼN', ['ŉ', 'ʼN']],
    ['(?i)[ŉ--a]', 'ŉ ʼN', ['ŉ', 'ʼN']],
    ['(?i)i[\u0307]', 'İ i\u0307', ['i\u0307']],
    ['(?i)[\\P{Lu}&&a]', 'aA', []],
    ['(?i)[\\p{Lu}&&a]', 'aA', ['a', 'A']],
    ['(?i)[[:^upper:]--b]+', 'aB1', ['1']],
    ['(?i)[ﬁﬂ]', 'ﬁ fi', ['ﬁ']],
    ['(?:(a)x?)+\\1', 'axaa', ['axaa']],
    ['(?=(a))\\1', 'ba', ['a']],
    ['(a)(?:b\\1|c\\1)', 'aba', ['aba']],
    ['(?<x>a)(?:b|c)\\k<x>', 'aba', ['aba']],
    ['(?:a?)*b', 'aab', ['aab']],
    ['(?:b|)*', 'bb', ['bb', '']],
    ['(?<=a{1,2})b', 'aab', ['b']],
    ['(?<=a\\R)b', 'a\nb', ['b']],
    ['(?<=(?s).)\\n', 'a\n', ['\n']],
    ['(a)(b)\\21', 'abb1', ['abb1']],
    ['[\\&-*]+', "&'*", ["&'*"]],
    ['[^a&&A]+', 'aA', ['aA']],
    ['(?w)\\bſ(?i:[ß\\p{Ll}])', 'ſÉ sé', ['ſÉ']],
    ['(?m)^|b', 'a\r\nb', ['', '', '']],
    ['(?m)(?:(^))', 'a\r\nb', ['', '']],
    ['(?<=\\R|x)b', 'xb', ['b']],
  ])('matches %s as the engine of macOS does', (pattern, text, found) => {
    expect(matches(pattern, text)).toEqual(found);
  });

  // On the Mac, each pattern matches no text only beside a whole character.
  it.each([
    ['$', '😀', [2]],
    ['\\Z', '😀\n', [2, 3]],
    ['\\z', '😀', [2]],
    ['(?m)$', '😀\nb', [2, 4]],
    ['(?m)^', '😀b', [0]],
    ['(?d)^', '😀b', [0]],
    ['(?d)$', '😀', [2]],
    ['\\B', '🇫🇷', [0, 2, 4]],
    ['(?w)\\B', '😀😀', []],
    ['(?!😀)', '😀a', [2, 3]],
    ['a*$', '😀', [2]],
  ])('never puts a match of %s inside a character of two halves', (pattern, text, found) => {
    expect(boundaries(text, pattern)).toEqual(found);
  });

  it("gives JavaScript's number for each of ICU's groups, back references too", () => {
    expect(captured('(a)(?>(b))(c)', 'abc')).toEqual(['abc', 'a', 'b', 'c']);
    expect(captured('(?<word>x)\\k<word>', 'xx')).toEqual(['xx', 'x']);
    expect(matches('(?>(a))\\1', 'aa ab')).toEqual(['aa']);
    expect(matches('(a)\\12', 'aa2 aa')).toEqual(['aa2']);
  });

  it('names a back reference that ignores case only in a text that could match by a longer form', () => {
    const read = readIcuPattern('(\\w+) \\1', true);
    expect(patternRegExp(read, 'The the').test('The the')).toBe(true);
    expect(() => patternRegExp(read, 'ß SS')).toThrow(
      'a back reference that ignores case, in a text with a character such as ß',
    );
  });

  it('names a back reference that ignores case beside a \\b only in a text with a letter such as ι', () => {
    const read = readIcuPattern(String.raw`\b(\w+) \1\b`, true);
    expect('a The the b'.match(patternRegExp(read, 'a The the b'))).toEqual(['The the']);
    expect(() => patternRegExp(read, 'aι')).toThrow('in a text with a letter such as ι');
  });

  it('names a new line in a look-behind only in a text with a CR LF', () => {
    const read = readIcuPattern('(?<=\\R)b', false);
    expect(patternRegExp(read, 'a\nb').test('a\nb')).toBe(true);
    expect(() => patternRegExp(read, 'a\r\nb')).toThrow(
      'a \\R or (?s). in a look-behind, in a text with a CR LF',
    );
  });

  it.each([
    ['(?:(a)|b)*', [1]],
    ['(?:(a)(b)?)+', [2]],
    ['((a)|b)+', [2]],
    ['(a?)*b', [1]],
    ['(?<=(ba|a))b(c)', [1]],
    ['(?<=(a))b', []],
    ['(a)?(b){1}(?:(c)|d)', []],
    ['(?:(a)b?)+', []],
  ])('names the groups of %s whose text JavaScript does not keep as ICU does', (pattern, lost) => {
    expect([...readIcuPattern(pattern, false).lost]).toEqual(lost);
  });

  it.each([
    ['a\\G', '\\G after the start of the pattern'],
    ['(\\Ga)', '\\G after the start of the pattern'],
    ['\\Ga|b', '\\G at the start of some alternatives and not others'],
    ['\\p', 'the escape \\p'],
    ['\\k1', 'the escape \\k'],
    ['\\c1', 'the escape \\c'],
    ['\\x{110000}', 'the escape \\x'],
    ['\\0', 'the escape \\0'],
    ['\\0400', 'the escape \\0'],
    ['\\uZZ', 'the escape \\u'],
    ['a\\', 'a \\ at the end'],
    ['(a', 'a group that does not close'],
    ['a)', 'a ) with no group to close'],
    ['(?#a', 'a comment that does not close'],
    ['(?P<a>b)', 'the group (?P'],
    ['*a', 'a * with nothing to repeat'],
    ['\\b+', 'a + with nothing to repeat'],
    ['a**', 'a * with nothing to repeat'],
    ['a{x}', 'a { that is not quoted'],
    ['a}', 'a } that is not quoted'],
    ['[a', 'a [ that does not close'],
    ['[]', 'a [ that does not close'],
    ['[\\Qab', 'a [ that does not close'],
    ['[\\Q\\E]', 'an empty class'],
    ['[a-\\d]', 'a range that ends in a set'],
    ['[a&&]', 'a && with no set after it'],
    ['[--a]', 'a -- with no set before it'],
    ['[[:alpha]', 'a [: that does not close'],
    ['[\\c1]', 'the escape \\c in a class'],
    ['[a\\', 'the escape \\ in a class'],
    ['\\2(a)', 'the back reference \\2'],
    ['(a)|b\\1', 'the back reference \\1 to a group that can be without text'],
    ['(a)?b\\1', 'the back reference \\1 to a group that can be without text'],
    ['(a\\1)', 'the back reference \\1 to a group that can be without text'],
    ['(?!(a))\\1', 'the back reference \\1 to a group that can be without text'],
    ['(?:(a)|b){2}\\1', 'the back reference \\1 to a group that can be without text'],
    ['(a?)+\\1', 'the back reference \\1 to a group that can be without text'],
    ['(?:(?<x>a)|b)\\k<x>', 'the back reference \\k<x> to a group that can be without text'],
    ['\\k<x>a', 'the back reference \\k<x>'],
    ['(?:|a)*', 'a * on a group that can match nothing'],
    ['(?:a??)+', 'a + on a group that can match nothing'],
    ['(?:a?)*?b', 'a * on a group that can match nothing'],
    ['(?:a?)++', 'a + on a group that can match nothing'],
    ['(a)(b)(\\21)', 'the back reference \\21'],
    ['(?i)(a)\\1(?-i)b', 'a back reference that ignores case, beside a part that does not'],
    ['\\X\\b', 'a \\b or a \\B in a pattern with a \\X'],
    [
      '\\w+(?<!b)\\b',
      'a \\b or a \\B in a pattern with a negative look-behind that something comes before',
    ],
    ['(?dm)^\\B', 'a \\b or a \\B in a pattern with a ^ with the flags d and m'],
    ['\\b(?<=\\R)', 'a \\b or a \\B in a pattern with a \\R or (?s). in a look-behind'],
    [
      '(?i)[A\\p{M}-[:Lu:]]',
      'a lone & or - after more than one member, in a set that ignores case',
    ],
    ['(?x)[a& &b]', 'a & and a & with white space between them, in a set'],
    ['(?x)[- -]', 'a - and a - with white space between them, in a set'],
    ['[\\p{L}-[a]\\d]', 'an escape for a set after the set of a lone & or -'],
    ['[a&-z]', 'a range that starts at an & that is not quoted'],
    ['(?<=a*)b', 'a look-behind with no longest match'],
    ['(?<=a??)b', 'a look-behind with no longest match'],
    ['(?<!a{2,})b', 'a look-behind with no longest match'],
    ['(?<=\\X)b', 'a look-behind with no longest match'],
    ['(?<=(?>ab?))c', 'an atomic group in a look-behind'],
    ['(?<=a?+)c', 'an atomic group in a look-behind'],
    ['(?<=(a)\\1)b', 'a back reference in a look-behind'],
    ['(?)a', 'the group (?)a'],
    ['\\p{RGI_Emoji}', 'the property RGI_Emoji, which holds strings of characters'],
    ['\\p{lettre}', 'the property name "lettre", which scriv-tools does not know'],
    ['a\\P{Script=Nope}', 'the property name "Script=Nope", which scriv-tools does not know'],
    ['[a[:lettre:]]', 'the property name "lettre", which scriv-tools does not know'],
    ['[\\p{L}&&\\p{}]', 'the property name "", which scriv-tools does not know'],
    ['[z-a]', 'the range z-a, which ends before it starts'],
    ['a{3,2}', 'the bounds {3,2}, which end before they start'],
    ['(?<x>a)|(?<x>b)', 'a second group with the name x'],
    ['a(?=b)?c', 'a ? on a look-ahead or a look-behind'],
    ['(?!b)*a', 'a * on a look-ahead or a look-behind'],
    ['(?<=a){2}b', 'a {2} on a look-ahead or a look-behind'],
    ['(?<!a)?+b', 'a ? on a look-ahead or a look-behind'],
  ])('names %s, which JavaScript cannot match as ICU does', (pattern, part) => {
    expect(() => readIcuPattern(pattern, false)).toThrow(part);
  });

  it('reads a quantifier on a group that holds a look-ahead', () => {
    expect(matches('(?:(?=b))?b', 'ab')).toEqual(['b']);
  });

  it('reads a set 100 sets deep, and stops on a deeper one', () => {
    expect(matches(nested('[', 100), 'ab')).toEqual(['a']);
    for (const deeper of [nested('[', 101), nested('[', 100_000), nested('[[a]&[', 60)]) {
      expect(() => readIcuPattern(deeper, false)).toThrow('a set more than 100 sets deep');
    }
  });
});
