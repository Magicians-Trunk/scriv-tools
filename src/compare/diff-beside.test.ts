import { describe, expect, it } from 'vite-plus/test';
import { matchesBeside } from './diff-beside.ts';

/** What the new text adds, between bars, and takes away, between braces, read beside another version. */
function read(was: string, now: string, other: string) {
  const { runs } = matchesBeside(was.split(''), now.split(''), other.split(''));
  let [a, b] = [0, 0];
  let shown = '';
  for (const run of [...runs, { a: was.length, b: now.length, length: 0 }]) {
    const [gone, came] = [was.slice(a, run.a), now.slice(b, run.b)];
    shown += (gone && `{${gone}}`) + (came && `|${came}|`) + was.slice(run.a, run.a + run.length);
    [a, b] = [run.a + run.length, run.b + run.length];
  }
  return shown;
}

describe('a comparison beside another version', () => {
  it('puts what both versions add where the other version has it', () => {
    expect(read('abc.', 'aTbc.xy.', 'abc.')).toBe('a|T|bc|.xy|.');
    expect(read('abc.', 'aTbc.xy.', 'abc.xy.')).toBe('a|T|bc.|xy.|');
    expect(read('abc.', 'abc.xy.', 'abc.xy.')).toBe('abc.|xy.|');
  });

  it('takes away what both versions take away at one place', () => {
    expect(read('a b b c', 'aT b c', 'a b c')).toBe('a|T| b {b }c');
  });

  it('reads a change that only the new version makes as with no other version', () => {
    expect(read('abc', 'abTc', 'xabc')).toBe('ab|T|c');
    expect(read('abc', 'abTc', 'abc')).toBe('ab|T|c');
    expect(read('abc', 'aTc', 'adc')).toBe('a{b}|T|c');
  });

  it('takes each change of the other version that the new one makes, and leaves each that it does not', () => {
    expect(read('abcdefg', 'aXbcdefg', 'aXbcdef')).toBe('a|X|bcdefg');
    expect(read('abc.', 'aTbc.xy.', '#abc.xy.')).toBe('a|T|bc|.xy|.');
    expect(read('abc.', 'aTbc.x.', 'abc.xy.')).toBe('a|T|bc.|x.|');
    expect(read('abc', 'abTc', 'c')).toBe('ab|T|c');
  });

  it('gives what the new version holds of what the other one puts in', () => {
    const { put } = matchesBeside('ab'.split(''), 'TaXYb'.split(''), 'aXYb'.split(''));
    expect(put).toEqual([{ a: 1, b: 2, length: 2 }]);
    expect(matchesBeside('ab'.split(''), 'aTb'.split(''), 'ab'.split('')).put).toEqual([]);
  });
});
