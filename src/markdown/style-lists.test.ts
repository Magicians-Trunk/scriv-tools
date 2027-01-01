import { describe, expect, it } from 'vite-plus/test';
import { ingestTrip, noQuestion, taking } from '../../test/layout-ingest.ts';
import type { UnsureCause } from './unsure-places.ts';
import { converting } from '../../test/layout-text.ts';
import { bare, spaced } from '../../test/round-trip.ts';
import { plainDocument } from '../document/document.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import type { FormatStyleModel } from '../compile/scrformat-layouts.ts';

const HEAD = '# A\n\n';
const LIST = 'no style in a list';

/** The sample of a style with no space around its paragraphs. */
const NO_SPACE = plainDocument('x');

/** Takes a file in where the format's style Own writes this text. */
const trip = (
  own: Partial<FormatStyleModel>,
  text: string,
  base: (format: Scrformat) => void = spaced,
  compile?: (settings: CompileXml) => void,
  picksReading = noQuestion,
) =>
  ingestTrip(
    (format) => {
      base(format);
      format.styles!.push({ name: 'Own', id: 'F-OWN', type: 'Para+Char', ...own });
    },
    HEAD + text,
    compile,
    [{ name: 'Own', id: 'S-OWN', type: 'Para' }],
    [],
    picksReading,
  );

describe('a list in a project with a style that writes the mark of a list', () => {
  it.each([
    ['+ a\n+ b\n+ c', '* a\n* b\n* c', { prefix: '+ ' }],
    ['- a\n- b', '* a\n* b', { prefix: '- ' }],
    ['+ a\n\n+ b', '* a\n\n* b', { prefix: '+ ' }],
    ['- a\n    - b\n- c', '* a\n    * b\n* c', { paraPrefix: '- ' }],
    ['- a\n- [ ] b', '* a\n* [ ] b', { paraPrefix: '- [ ] ' }],
    ['+ a\n+ b ;', '* a\n* b ;', { paraPrefix: '+ ', paraSuffix: ' ;' }],
    ['+\n+ b', '* \n* b', { paraPrefix: '+ ' }],
    ['+ a\n\n+ b', '* a\n\n* b', { paraPrefix: '+ ', format: NO_SPACE }],
  ])('stays a list for %j, which the style writes otherwise', async (text, now, own) => {
    const { again, paragraphs, otherwise } = await trip(own, text);
    expect(again).toBe(HEAD + now);
    expect(new Set(paragraphs.map(([style]) => style))).toEqual(new Set([LIST]));
    expect(paragraphs.map(([, words]) => words).join('')).not.toMatch(/^[-+*]/m);
    expect(otherwise).toHaveLength(1);
  });

  it('stays a list where an item has a wrapped line, which joins the line before', async () => {
    const { again, otherwise } = await trip({ paraPrefix: '+ ' }, '+ a\n  more');
    expect(again).toBe(`${HEAD}* a more`);
    expect(otherwise).toEqual([
      'The compile writes the mark or the indent of 1 list line otherwise, the first on line 3.',
      'The compile joins 1 wrapped line to the line before, the first on line 4.',
    ]);
  });

  it.each([
    ['1. red\n2. blue', { paraPrefix: '1. ' }, []],
    ['* a\n* b', { paraPrefix: '* ' }, ['list']],
    ['* a', { prefix: '* ' }, ['list']],
    ['1. a', { prefix: '1. ' }, ['list']],
    ['* a\n    * b\n* c', { paraPrefix: '* ' }, []],
  ])('stays a list for %j, which a list writes the same', async (text, own, causes) => {
    const asked: UnsureCause[] = [];
    const picks = taking(asked);
    const { again, paragraphs, otherwise } = await trip(own, text, spaced, undefined, picks);
    expect(asked).toEqual(causes);
    expect(again).toBe(HEAD + text);
    expect(new Set(paragraphs.map(([style]) => style))).toEqual(new Set([LIST]));
    expect(otherwise).toEqual([]);
  });

  it.each([
    ['+ a\n+ b', { paraPrefix: '+ ' }],
    ['+ a\n\n+ b', { paraPrefix: '+ ' }],
    ['1. a\n1. b', { paraPrefix: '1. ' }],
    ['+ a ;\n+ b ;', { paraPrefix: '+ ', paraSuffix: ' ;' }],
    ['+ a\n+ b!', { paraPrefix: '+ ', suffix: '!' }],
    ['+ a\n+ b\n', { paraPrefix: '+ ', format: NO_SPACE }],
  ])('is text of the style for %j, which only the style writes', async (text, own) => {
    const { again, paragraphs, otherwise } = await trip(own, text);
    expect(again).toBe(HEAD + text);
    expect(paragraphs).toEqual([
      ['Own', 'a'],
      ['Own', 'b'],
    ]);
    expect(otherwise).toEqual([]);
  });

  it('is text of a raw markup style, which writes a mark that a list escapes', async () => {
    const own = { paraPrefix: '* ', rawMarkup: true };
    const { again, paragraphs } = await trip(own, '* [x] a', bare, converting);
    expect(again).toBe(`${HEAD}* [x] a`);
    expect(paragraphs).toEqual([['Own', '[x] a']]);
  });

  it('asks of a task that a style writes too, and takes a list where the compile escapes the style', async () => {
    const own = { paraPrefix: '* [ ] ' };
    const asked: UnsureCause[] = [];
    const listed = await trip(own, '* [ ] a', spaced, undefined, taking(asked));
    expect([listed.paragraphs, asked]).toEqual([[[LIST, '[ ] a']], ['list']]);
    // The compile escapes the box in the style's own text too.
    const escaped = await trip(own, '* [ ] a', bare, converting);
    expect(escaped.again).toBe(`${HEAD}* \\[ \\] a`);
    expect(escaped.paragraphs).toEqual([[LIST, '[ ] a']]);
    expect(escaped.otherwise).toEqual([
      'The compile writes a backslash before marks in 1 text, the first on line 3.',
    ]);
  });

  it.each(['+ ', '- ', '  + '])(
    'is text of the style for "%sone", which has one item',
    async (mark) => {
      for (const own of [{ prefix: mark }, { paraPrefix: mark }]) {
        const { again, paragraphs, otherwise } = await trip(own, `${mark}one`, bare);
        expect(again).toBe(`${HEAD}${mark}one`);
        expect(paragraphs).toEqual([['Own', 'one']]);
        expect(otherwise).toEqual([]);
      }
    },
  );

  it('stays a list beside text of the style, where its mark is another', async () => {
    const text = '+ one\n\n* two\n* three';
    const { again, paragraphs, otherwise } = await trip({ paraPrefix: '+ ' }, text);
    expect(again).toBe(HEAD + text);
    expect(paragraphs).toEqual([
      ['Own', 'one'],
      [LIST, 'two'],
      [LIST, 'three'],
    ]);
    expect(otherwise).toEqual([]);
  });

  it('stays a list where the style does not write each item', async () => {
    const { again, paragraphs, otherwise } = await trip({ paraPrefix: '+ ' }, '+\n+ two\n  * in');
    expect(again).toBe(`${HEAD}* \n* two\n    * in`);
    expect(paragraphs).toEqual([
      [LIST, ''],
      [LIST, 'two'],
      [LIST, 'in'],
    ]);
    expect(otherwise).toHaveLength(1);
  });

  it('stays a list where the style writes only a part of its mark', async () => {
    const { again, paragraphs, otherwise } = await trip({ paraPrefix: '+' }, '+ one');
    expect(again).toBe(`${HEAD}* one`);
    expect(paragraphs).toEqual([[LIST, 'one']]);
    expect(otherwise).toHaveLength(1);
  });
});

describe('a style of a format that escapes special characters', () => {
  it('takes the text that starts and ends as the compile escapes that of the style', async () => {
    const own = { paraPrefix: '[c] ', paraSuffix: ' ;_' };
    const text = String.raw`\[c\] one ;\_`;
    const { again, paragraphs, otherwise } = await trip(own, text, bare, converting);
    expect(again).toBe(HEAD + text);
    expect(paragraphs).toEqual([['Own', 'one']]);
    expect(otherwise).toEqual([]);
  });
});
