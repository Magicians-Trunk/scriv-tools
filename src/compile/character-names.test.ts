import { describe, expect, it } from 'vite-plus/test';
import { readIcuPattern } from './icu-pattern.ts';
import { patternRegExp } from './icu-regexp.ts';

/** Every match of an ICU pattern in `text`. */
const matches = (pattern: string, text: string, ignoresCase = false) =>
  [...text.matchAll(patternRegExp(readIcuPattern(pattern, ignoresCase), text))].map(
    ([match]) => match,
  );

describe('\\N{…} in a pattern', () => {
  it.each([
    ['\\N{LATIN SMALL LETTER A}', 'Aa', ['a']],
    ['\\N{latin small letter a}', 'Aa', ['a']],
    ['\\N{Latin Small Letter A}', 'Aa', ['a']],
    ['\\N{LATIN SMALL LETTER SHARP S}', 'sß', ['ß']],
    ['\\N{GRINNING FACE}', 'a😀', ['😀']],
    ['\\N{ZERO WIDTH NO-BREAK SPACE}', 'a﻿', ['﻿']],
    // The name as Unicode first wrote it, not the correction an alias gives.
    ['\\N{PRESENTATION FORM FOR VERTICAL RIGHT WHITE LENTICULAR BRAKCET}', '︘', ['︘']],
  ])('matches the character %s names, by its name in any case', (pattern, text, found) => {
    expect(matches(pattern, text)).toEqual(found);
  });

  it.each([
    ['\\N{CJK UNIFIED IDEOGRAPH-4E00}', '一'],
    ['\\N{cjk unified ideograph-9fff}', '鿿'],
    ['\\N{HANGUL SYLLABLE GA}', '가'],
    ['\\N{hangul syllable gag}', '각'],
    ['\\N{TANGUT IDEOGRAPH-17000}', '\u{17000}'],
  ])(
    'matches the character %s names by a name Unicode makes from its code point',
    (pattern, char) => {
      expect(matches(pattern, `a${char}`)).toEqual([char]);
    },
  );

  it('matches as a character does: in a class and a range, repeated, and ignoring case', () => {
    expect(matches('[\\N{LATIN SMALL LETTER A}-\\N{LATIN SMALL LETTER C}]+', 'abcd')).toEqual([
      'abc',
    ]);
    expect(matches('\\N{DIGIT ONE}{2}', '1111')).toEqual(['11', '11']);
    expect(matches('\\N{LATIN CAPITAL LETTER A}', 'aA', true)).toEqual(['a', 'A']);
    expect(matches('\\N{LATIN CAPITAL LETTER A}', 'aA')).toEqual(['A']);
  });

  it('passes over white space and comments in the name with the flag x', () => {
    expect(matches('(?x)\\N {SP#comment\nACE}', 'a b')).toEqual([' ']);
    expect(matches('(?x)[\\N{SP ACE}]', 'a b')).toEqual([' ']);
    expect(() => readIcuPattern('(?x)\\N{LATIN SMALL LETTER A}', false)).toThrow(
      'no character has the name LATINSMALLLETTERA',
    );
  });

  it.each([
    ['\\N{NOT A NAME}', 'no character has the name NOT A NAME'],
    ['\\N{LATIN_SMALL_LETTER_A}', 'no character has the name LATIN_SMALL_LETTER_A'],
    ['\\N{LATIN-SMALL-LETTER-A}', 'no character has the name LATIN-SMALL-LETTER-A'],
    ['\\N{LATINSMALLLETTERA}', 'no character has the name LATINSMALLLETTERA'],
    ['\\N{LATIN SMALL LETTER  A}', 'no character has the name LATIN SMALL LETTER  A'],
    ['\\N{ LATIN SMALL LETTER A}', 'no character has the name  LATIN SMALL LETTER A'],
    ['\\N{latın small letter a}', 'no character has the name latın small letter a'],
    ['\\N{CJK UNIFIED IDEOGRAPH-04E00}', 'no character has the name CJK UNIFIED IDEOGRAPH-04E00'],
    ['\\N{BYTE ORDER MARK}', 'no character has the name BYTE ORDER MARK'],
    [
      '\\N{PRESENTATION FORM FOR VERTICAL RIGHT WHITE LENTICULAR BRACKET}',
      'no character has the name PRESENTATION FORM FOR VERTICAL RIGHT WHITE LENTICULAR BRACKET',
    ],
    ['\\N{NULL}', 'no character has the name NULL'],
    ['\\N{LINE FEED}', 'no character has the name LINE FEED'],
    ['\\N{<control-0009>}', 'no character has the name <control-0009>'],
    ['\\N{<private-use-E000>}', 'no character has the name <private-use-E000>'],
    ['\\N{}', 'no character has the name '],
    ['[\\N{NOT A NAME}]', 'no character has the name NOT A NAME'],
    ['\\N{SPACE', 'a \\N{ that does not close'],
    ['\\NSPACE', 'a \\N with no {'],
    ['\\N {SPACE}', 'a \\N with no {'],
    ['\\N', 'a \\N with no {'],
  ])('stops on %s, which names no character as ICU reads names', (pattern, part) => {
    expect(() => readIcuPattern(pattern, false)).toThrow(part);
  });
});
