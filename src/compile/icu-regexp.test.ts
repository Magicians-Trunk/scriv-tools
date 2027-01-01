import { describe, expect, it } from 'vite-plus/test';
import { readIcuPattern } from './icu-pattern.ts';
import { patternRegExp } from './icu-regexp.ts';

describe('patternRegExp', () => {
  it('finds every match of a pattern in the text', () => {
    expect('a1b22'.match(patternRegExp(readIcuPattern('\\d+', false), 'a1b22'))).toEqual([
      '1',
      '22',
    ]);
  });

  it('makes the word boundaries with the flag w for the text it searches', () => {
    const text = 'ab cd';
    const found = [...text.matchAll(patternRegExp(readIcuPattern('(?w)\\B', false), text))];
    expect(found.map(({ index }) => index)).toEqual([1, 4]);
  });

  it('names word boundaries with the flag w that a text repeats too long to tell apart', () => {
    const repeated = `x ${'นา'.repeat(800)} y`;
    expect(() => patternRegExp(readIcuPattern('(?w)\\b', false), repeated)).toThrow(
      'word boundaries with the flag w in a text that holds the same 256 characters',
    );
  });

  it('finds the matches of a pattern at \\G anew each time one object searches its text', () => {
    const regex = patternRegExp(readIcuPattern('\\Ga*', false), 'aab');
    expect('aab'.replace(regex, 'x')).toBe('xxb');
    expect('aab'.replace(regex, 'x')).toBe('xxb');
    expect(regex.exec('b')?.[0]).toBe('');
  });
});
