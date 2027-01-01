import { describe, expect, it } from 'vite-plus/test';
import { wholeWordSource } from '../project/search-query.ts';
import { literalPattern } from '../compile/literal-pattern.ts';
import type { RowBack } from '../compile/text-steps-back.ts';
import { placesBack } from './places-back.ts';

/** A row that turns each match of `text` back into `into`. */
const row = (text: string, into: string): RowBack => ({
  pattern: new RegExp(literalPattern(text, false).source, 'gv'),
  back: () => into,
  longest: text.length,
});

/** A row that turns back only the matches of `text` that are whole words. */
const wordRow = (text: string, into: string): RowBack => ({
  ...row(text, into),
  pattern: new RegExp(wholeWordSource(text), 'gv'),
});

/** Each text of `length` characters, each one of `letters`. */
const textsOf = (letters: readonly string[], length: number): string[] =>
  length === 0
    ? ['']
    : textsOf(letters, length - 1).flatMap((text) => letters.map((letter) => text + letter));

/** A text run back through the rows on its own, one pass each. */
const runBack = (text: string, rows: readonly RowBack[]) =>
  rows.reduce((each, { pattern, back }) => each.replace(pattern, back), text);

/** An accent, which goes on the letter before it. */
const ACCENT = '\u0301';

describe('placesBack: a piece of the text run back on its own', () => {
  it.each([
    ['no row', ['a', 'b'], []],
    ['one row whose matches overlap themselves', ['a', 'b'], [row('aba', 'x')]],
    ['a row whose text a later row matches', ['a', 'b'], [row('ab', 'ba'), row('ba', 'b')]],
    ['rows that write longer text and shorter text', ['a', 'b'], [row('a', 'bb'), row('bba', 'a')]],
    ['a row of whole words', ['a', ' ', ACCENT], [wordRow('a', 'aa'), row(' ', 'a')]],
    ['a row that writes accents', ['a', ' '], [row('a ', ACCENT), wordRow('a', 'b')]],
    ['a row whose matches run over the end of a line', ['a', '\n'], [row('a\na', 'x')]],
    ['characters of two code units', ['𝒳', 'a'], [wordRow('a', '𝒳𝒳'), row('𝒳𝒳', 'a')]],
  ])('gives each piece from the start of a line, with %s', (_, letters, rows) => {
    for (const middle of textsOf(letters, 6)) {
      const text = `${letters[0]!.repeat(4)}\n${middle}\n${middle}${letters[0]!}`;
      const places = placesBack(text, rows);
      for (const from of [0, text.indexOf('\n') + 1]) {
        for (const end of [from, text.lastIndexOf('\n') - 2, text.lastIndexOf('\n'), text.length]) {
          const own = places.own(from, end);
          const whole = runBack(text.slice(from, end), rows);
          // The text and the places come too, to name the case that fails.
          expect({
            text,
            from,
            end,
            own: own.slice(0, own.length),
            middle: own.slice(2, own.length - 1),
          }).toEqual({ text, from, end, own: whole, middle: whole.slice(2, whole.length - 1) });
        }
      }
    }
  });

  it('gives a piece that starts inside a match that a row turned back', () => {
    const text = 'one-\n\n# two-\n\n# three';
    const places = placesBack(text, [row('-\n\n# ', 'Q')]);
    const at = text.indexOf('# two');
    expect([places.back, places.splits(at)]).toEqual(['oneQtwoQthree', true]);
    const own = places.own(at, text.length);
    expect(own.slice(0, own.length)).toBe('# twoQthree');
  });
});
