import { describe, expect, it } from 'vite-plus/test';
import { dashCell, indentUnder, markdownStyleSchema, measuredCells } from './markdown-style.ts';

describe('indentUnder', () => {
  it('goes in four spaces, as Scrivener does, with no indent given', () => {
    expect(indentUnder({}, '100.')).toBe(4);
  });

  it('never goes in less than the mark above', () => {
    expect(indentUnder({ listIndent: '2' }, '-')).toBe(2);
    expect(indentUnder({ listIndent: '2' }, '10.')).toBe(4);
  });
});

describe('dashCell', () => {
  it('writes the row of Scrivener with no style', () => {
    const sides = ['left', 'center', 'right', 'justified'] as const;
    expect(sides.map((side) => dashCell({}, side))).toEqual([
      ' :----- ',
      ' :-----: ',
      ' -----: ',
      ' ----- ',
    ]);
  });

  it('has a dash at least', () => {
    expect(dashCell({ tableDashes: 'heading' }, 'center', 1)).toBe(' :-: ');
  });
});

describe('measuredCells', () => {
  it.each([
    ['a character of two code units', ['𝒜', 'ab'], [' 𝒜   ', ' ab  ']],
    ['a Chinese character, which takes two places', ['太郎', 'abc'], [' 太郎 ', ' abc  ']],
    ['an emoji of more than one character', ['👩‍💻', 'abcd'], [' 👩‍💻   ', ' abcd ']],
    ['an accent of its own', ['e\u0301', 'abc'], [' e\u0301   ', ' abc ']],
  ])('gives a column three places at least, with %s', (_, texts, written) => {
    const cells = texts.map((words, row) => ({
      row,
      column: 0,
      alignment: 'left' as const,
      text: ` ${words} `,
    }));
    expect(measuredCells({ tableDashes: 'columns' }, cells)).toEqual(written);
  });
});

describe('markdownStyleSchema', () => {
  it.each([{ listMark: '•' }, { listIndent: '6' }, { tableDashes: 0 }, { other: true }])(
    'refuses %j',
    (style) => {
      expect(markdownStyleSchema.safeParse(style).success).toBe(false);
    },
  );
});
