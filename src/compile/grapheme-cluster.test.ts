import { describe, expect, it } from 'vite-plus/test';
import { readIcuPattern } from './icu-pattern.ts';
import { patternRegExp } from './icu-regexp.ts';

/** ICU's own grapheme clusters, as Node's ICU finds them. */
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** Text around one character, for each rule that can join it to what is before or after it. */
const around = (char: string) => [
  `a${char}\u0301`,
  `${char}a`,
  `\u0915\u094D${char}\u094D\u0915`,
  `\u{1f469}${char}\u200D\u{1f469}`,
  char.repeat(3),
  `\u1100${char}\u11A8`,
];

/**
 * The code points of the planes with characters of their own rules, not ideographs or private use, and
 * of the tags: the first of each part, and the one after its last.
 */
const PARTS = [
  [0, 0x2000],
  [0x2000, 0x10000],
  [0x10000, 0x18000],
  [0x18000, 0x20000],
  [0x20000, 0x30000],
  [0xe0000, 0xe1000],
] as const;
const SAME_RULES = /[\p{Ideographic}\p{Co}\p{Cs}]/v;

describe('\\X', () => {
  it.each(PARTS)(
    "finds each grapheme cluster as ICU's own segmentation does, from %i to %i",
    (from, to) => {
      // A pattern with no word boundary test is the same for every text.
      const cluster = patternRegExp(readIcuPattern('\\X', false), '');
      const differ: string[] = [];
      for (let codePoint = from; codePoint < to; codePoint += 1) {
        const char = String.fromCodePoint(codePoint);
        if (SAME_RULES.test(char)) {
          continue;
        }
        for (const text of around(char)) {
          const expected = Array.from(segmenter.segment(text), ({ segment }) => segment);
          if (text.match(cluster)?.join('|') !== expected.join('|')) {
            differ.push(text);
          }
        }
      }
      expect(differ).toEqual([]);
    },
  );
});
