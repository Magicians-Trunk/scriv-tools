/** The lines of a document as the conversion of rich text writes them, as Scrivener 3.5.2 does. */
import { describe, expect, it } from 'vite-plus/test';
import { cell, inlines, render, row } from '../../test/document-text-input.ts';

const RICH = { richText: { escape: true } };

/** Text in a paragraph of level 3 and in a style. */
const level = (style: number) => [
  `<$Scr_H::3><$Scr_Ps::${style}>said<!$Scr_Ps::${style}><!$Scr_H::3>`,
];

describe('a header level', () => {
  it('writes the hashes of the level of the paragraph, where it is in no style', async () => {
    expect(await render(['<$Scr_H::3>Three<!$Scr_H::3>', 'text'], RICH)).toBe('### Three\n\ntext');
    expect(await render(['<$Scr_H::3>Three<!$Scr_H::3>'])).toBe('Three');
    expect(await render(['<$Scr_H::3><!$Scr_H::3>', 'text'], RICH)).toBe('\ntext');
  });

  it('is that of the style in a style, and none in one with no level or in raw markup', async () => {
    expect(await render(level(11), RICH)).toBe('## said');
    expect(await render(level(7), RICH)).toBe('said');
    expect(await render(level(12), RICH)).toBe('said');
  });
});

describe('the spaces at the start of a line', () => {
  it('go with the conversion of rich text, where the line has words', async () => {
    const lines = ['  \u2003one', inlines(' ', { rtf: '{\\b  two}' }), '   '];
    expect(await render(lines, RICH)).toBe('one\n\n**two**\n\n   ');
    expect(await render(['  one'])).toBe('  one');
  });
});

describe('the ends of a style', () => {
  it('have their marks escaped as the text does, but in raw markup', async () => {
    expect(await render(['a <$Scr_Cs::5>b_c<!$Scr_Cs::5>'], RICH)).toBe(String.raw`a \{==b\_c==\}`);
    const unescaped = { richText: { escape: false } };
    expect(await render(['a <$Scr_Cs::5>b_c<!$Scr_Cs::5>'], unescaped)).toBe(
      String.raw`a {==b\_c==}`,
    );
  });
});

describe('the lines of raw markup and code', () => {
  const heading = '<$Scr_Ps::12>raw<!$Scr_Ps::12>';
  const code = '<$Scr_Ps::1>code<!$Scr_Ps::1>';
  const markup = '<$Scr_Ps::13><b>raw</b><!$Scr_Ps::13>';

  it.each([true, false])(
    'stand with no empty line in one style, with escape %s',
    async (escape) => {
      expect(
        await render(['one', heading, heading, code, code, 'two'], { richText: { escape } }),
      ).toBe('one\n\nraw\nraw\n\n\t```code```\n\t```code```\n\ntwo');
    },
  );

  it.each([true, false])(
    'stand apart in two styles, but for markup with nothing of its own under code, with escape %s',
    async (escape) => {
      const options = { richText: { escape } };
      expect(await render([code, markup], options)).toBe('\t```code```\n<b>raw</b>');
      expect(await render([markup, code], options)).toBe('<b>raw</b>\n\n\t```code```');
      expect(await render([code, heading], options)).toBe('\t```code```\n\nraw');
      expect(await render([heading, markup], options)).toBe('raw\n\n<b>raw</b>');
    },
  );
});

describe('a table that starts its document', () => {
  it('has no empty line after it with the conversion of rich text', async () => {
    const table = row(cell('a'));
    expect(await render([table, 'after'], RICH)).toBe('| :----- |\n| a |\nafter');
    expect(await render(['before', table, 'after'], RICH)).toBe(
      'before\n\n| :----- |\n| a |\n\nafter',
    );
  });
});
