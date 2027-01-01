import { describe, expect, it } from 'vite-plus/test';
import { filledPieces, isFilledText, withValues } from './filled-text.ts';

describe('a compiled text beside the same text with its placeholders', () => {
  it('gives each placeholder its value, and the backslashes before it', () => {
    const pieces = filledPieces('Page <$n> of \\<$t>.', 'Page 12 of <$t>.')!;
    expect(pieces).toEqual([
      { text: 'Page ' },
      { text: '<$n>', value: '12' },
      { text: ' of ' },
      { text: '\\<$t>', value: '<$t>' },
      { text: '.' },
    ]);
    expect(isFilledText(pieces, 'Page <$n> of <$t>.')).toBe(true);
    expect(isFilledText(pieces, 'Page 12 of \\<$t>.')).toBe(true);
    expect(isFilledText(pieces, 'Page 13 of <$t>.')).toBe(false);
    expect(withValues('Page <$n> and <$n>, <$x>.', pieces)).toBe('Page 12 and <$n>, <$x>.');
  });

  it('gives no pieces with no placeholder, or where the other text differs', () => {
    expect(filledPieces('Page.', 'Page.')).toBeUndefined();
    expect(filledPieces('Page <$n>.', 'Leaf 12.')).toBeUndefined();
    expect(filledPieces('Page <$n>.', 'Page 12!')).toBeUndefined();
    expect(filledPieces('Page <$n> of <$t>.', 'Page 12.')).toBeUndefined();
  });

  it('gives no pieces where the texts around a placeholder would share a character', () => {
    expect(filledPieces('ab<$n>ba', 'aba')).toBeUndefined();
    expect(filledPieces('ab<$n>ba', 'abba')).toEqual([
      { text: 'ab' },
      { text: '<$n>', value: '' },
      { text: 'ba' },
    ]);
  });
});
