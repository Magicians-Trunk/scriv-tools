import { describe, expect, it } from 'vite-plus/test';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { bare, spaced } from '../../test/round-trip.ts';
import { plainDocument } from '../document/document.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import type { FormatStyleModel } from '../compile/scrformat-layouts.ts';

const HEAD = '# A\n\n';

/** A style that writes a line before its run, and a bar before each paragraph. */
const BARS = { prefix: '::\n', paraPrefix: '| ' };

/** Two quotes with a first line of their own, that write their mark on each line. */
const NOTE = { prefix: '> Note:\n', paraPrefix: '> ' };
const TIP = { prefix: '> Tip:\n', paraPrefix: '> ' };

/** Bare sections with a single return between two of them. */
function single(format: Scrformat) {
  bare(format);
  format.separatorSettings.textSeparators.between = { type: 'Single', text: '' };
}

/** Takes a file in where the format's styles Own and Tip write this text. */
const trip = (
  own: Partial<FormatStyleModel>,
  text: string,
  base: (format: Scrformat) => void = spaced,
) =>
  ingestTrip(
    (format) => {
      base(format);
      format.styles!.push(
        { name: 'Own', id: 'F-OWN', type: 'Para+Char', ...own },
        { name: 'Tip', id: 'F-TIP', type: 'Para+Char', ...TIP },
      );
    },
    HEAD + text,
    undefined,
    [
      { name: 'Own', id: 'S-OWN', type: 'Para' },
      { name: 'Tip', id: 'S-TIP', type: 'Para' },
    ],
  );

describe('the lines between the paragraphs of a run', () => {
  it.each<[string, Partial<FormatStyleModel>, (format: Scrformat) => void, end: string]>([
    ['the style has no space', { ...BARS, format: plainDocument('x') }, spaced, '\n'],
    ['the project keeps each return', BARS, single, ''],
  ])('are empty paragraphs of its style where %s', async (_, own, base, end) => {
    const text = `::\n| a\n\n| b${end}`;
    const { again, paragraphs, otherwise } = await trip(own, text, base);
    expect(again).toBe(HEAD + text);
    expect(paragraphs).toEqual([
      ['Own', 'a'],
      ['Own', ''],
      ['Own', 'b'],
    ]);
    expect(otherwise).toEqual([]);
  });

  it.each([
    ['> Note:\n> a\n> b\n> \n> c\n', ['Own', 'Own', 'Own'], 6, 'Own'],
    ['> Note:\n> a\n> Tip:\n> b\n> \n> c\n', ['Own', 'Tip', 'Tip'], 7, 'Tip'],
  ])('lose the mark alone in %j, which the review says', async (text, styles, line, style) => {
    const { again, paragraphs, otherwise } = await trip(NOTE, text);
    expect(again).toBe(HEAD + text.replace('> \n', '\n'));
    expect(paragraphs).toEqual(['a', 'b', 'c'].map((words, at) => [styles[at], words]));
    expect(otherwise).toEqual([
      `Line ${line} is a quote mark alone after text in the style ${style}. The compile does not write that mark.`,
    ]);
  });
});

describe('a run beside blocks that come in as raw markup', () => {
  it('holds its paragraphs, and none after the markup', async () => {
    const text = '::\n| a\n\n| b\n\n---\n\n| c';
    const { again, paragraphs, otherwise } = await trip(BARS, text);
    expect(again).toBe(HEAD + text);
    expect(paragraphs.slice(0, 2)).toEqual([
      ['Own', 'a'],
      ['Own', 'b'],
    ]);
    expect(paragraphs.slice(2).map(([style]) => style)).not.toContain('Own');
    expect(otherwise).toEqual([]);
  });

  it('holds its paragraphs before a list, whose text is no line of the run', async () => {
    const text = '::\n| a\n\n| b\n\n* c\n* d';
    const { again, paragraphs, otherwise } = await trip(BARS, text);
    expect(again).toBe(HEAD + text);
    expect(paragraphs).toEqual([
      ['Own', 'a'],
      ['Own', 'b'],
      ['no style in a list', 'c'],
      ['no style in a list', 'd'],
    ]);
    expect(otherwise).toEqual([]);
  });

  it('keeps three quotes apart as quotes, by an empty paragraph between each two', async () => {
    const text = '> a\n\n> b\n\n> c\n';
    const { again, paragraphs, otherwise } = await trip({}, text);
    expect(again).toBe(HEAD + text);
    expect(paragraphs).toEqual([
      ['Block Quote', 'a'],
      [undefined, ''],
      ['Block Quote', 'b'],
      [undefined, ''],
      ['Block Quote', 'c'],
    ]);
    expect(otherwise).toEqual([]);
  });

  it('keeps two quotes that come in as raw markup apart', async () => {
    const text = '> * x\n\n> * y';
    const { again, paragraphs, otherwise } = await trip({}, text);
    expect(again).toBe(HEAD + text);
    expect(paragraphs).toEqual([
      ['Raw Markup', '> * x'],
      ['Raw Markup', ''],

      ['Raw Markup', '> * y'],
    ]);
    expect(otherwise).toEqual([]);
  });

  it('names the fence of code where the format has no style for code', async () => {
    const { again, otherwise } = await trip({}, '```\nc\n```', (format) => {
      bare(format);
      format.styles = format.styles!.filter(({ name }) => name !== 'Code Block');
    });
    expect(again).toBe(`${HEAD}c`);
    expect(otherwise).toContain(
      'The compile writes the fence of 1 code block otherwise, the first on line 3.',
    );
  });
});
