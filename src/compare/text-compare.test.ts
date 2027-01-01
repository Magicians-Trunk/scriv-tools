import { describe, expect, it } from 'vite-plus/test';
import { firstDifference } from './text-compare.ts';

describe('firstDifference', () => {
  it('finds nothing between a text and itself', () => {
    expect(firstDifference('one\ntwo', 'one\ntwo')).toBeUndefined();
  });

  it('gives the first line that differs, counted from 1, and what each text holds there', () => {
    expect(firstDifference('one\ntwo\nthree', 'one\n2\n3')).toEqual({
      line: 2,
      was: 'two',
      now: '2',
    });
  });

  it('gives the line only one text has when the other ends first', () => {
    expect(firstDifference('one', 'one\ntwo')).toEqual({ line: 2, now: 'two' });
    expect(firstDifference('one\ntwo', 'one')).toEqual({ line: 2, was: 'two' });
  });
});
