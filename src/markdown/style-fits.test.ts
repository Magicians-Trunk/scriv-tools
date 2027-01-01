import { describe, expect, it } from 'vite-plus/test';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { fittedStyle, SeveralStylesError, styleFitsIn } from './style-fits.ts';
import type { StyleFits } from './style-fits.ts';

/** The format writes text for Tip alone. */
const ON: StyleFits = {
  fitting: true,
  original: true,
  marked: new Set(['Tip']),
  tight: new Set(),
  endsLists: false,
  picked: [],
};

const paragraph = (style?: string): WrittenParagraph => ({
  ...(style === undefined ? {} : { style }),
  text: [{ text: 'Old words' }],
});

/** The words of the block, for a choice of its style. */
const words = () => 'New words';

describe('fittedStyle', () => {
  it('gives the usual style where no other style could make the block', () => {
    expect(fittedStyle(undefined, undefined, undefined, ON, 'Body', words)).toBe('Body');
    expect(fittedStyle(undefined, 'Tip', undefined, ON, 'Body', words)).toBe('Body');
  });

  it('gives new text the style that fits it while the toggle is on, and none while it is off', () => {
    expect(fittedStyle(undefined, 'Bullet', undefined, ON, undefined, words)).toBe('Bullet');
    expect(fittedStyle(undefined, 'Bullet', undefined, { ...ON, fitting: false }, 'X', words)).toBe(
      undefined,
    );
  });

  it('keeps the style of the paragraph it edits, where that style fits, while Map to style of original is on', () => {
    expect(fittedStyle(undefined, 'Bullet', paragraph(), ON, 'Bullet', words)).toBe(undefined);
    expect(fittedStyle(undefined, 'Bullet', paragraph('Body'), ON, 'Bullet', words)).toBe('Body');
    expect(fittedStyle(['Aside', 'Box'], undefined, paragraph('Box'), ON, undefined, words)).toBe(
      'Box',
    );
  });

  it('lets the toggle decide where the original style does not fit, or the switch is off', () => {
    expect(fittedStyle(undefined, 'Bullet', paragraph('Tip'), ON, 'Bullet', words)).toBe('Bullet');
    expect(
      fittedStyle(
        undefined,
        'Bullet',
        paragraph('Body'),
        { ...ON, original: false },
        'Body',
        words,
      ),
    ).toBe('Bullet');
  });

  it('stops where several styles fit and no original decides, with each style as a fix', () => {
    const several = () =>
      fittedStyle(['Aside', 'Box'], undefined, paragraph('Tip'), ON, undefined, words);
    expect(several).toThrow(SeveralStylesError);
    expect(several).toThrow('The text fits the styles Aside, Box, and none of them wins.');
    const off = { ...ON, original: false };
    expect(() =>
      fittedStyle(['Aside', 'Box'], undefined, paragraph('Box'), off, undefined, words),
    ).toThrow(
      expect.objectContaining({
        texts: [{ in: '', words: 'New words', nth: 0, more: 0, styles: ['Aside', 'Box'] }],
      }),
    );
  });
});

describe('styleFitsIn', () => {
  const marked = new Set(['Tip']);

  it('turns both settings on where the Source step has no settings', () => {
    expect(styleFitsIn(undefined, { marked, tight: new Set(), endsLists: false })).toEqual({
      fitting: true,
      original: true,
      marked,
      tight: new Set(),
      endsLists: false,
      picked: [],
    });
  });

  it("reads the Source step's settings", () => {
    const settings = { rules: {}, fittingStyle: false, originalStyle: false };
    expect(styleFitsIn(settings, { marked, tight: new Set(), endsLists: false })).toEqual({
      fitting: false,
      original: false,
      marked,
      tight: new Set(),
      endsLists: false,
      picked: [],
    });
  });
});
