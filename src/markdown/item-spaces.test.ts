import { describe, expect, it } from 'vite-plus/test';
import { asideTrip } from '../../test/aside-trip.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { converting } from '../../test/layout-text.ts';
import { bare, spaced } from '../../test/round-trip.ts';
import { BULLET, LIST, PARA, PLAIN, listItem } from '../../test/rtf-builder.ts';
import { field, STYLES } from '../../test/fixture.ts';
import type { FormatStyleModel } from '../compile/scrformat-layouts.ts';
import type { Scrformat } from '../compile/scrformat.ts';

/** Bare sections with a single return between two of them, where an empty line is a paragraph. */
function single(format: Scrformat) {
  bare(format);
  format.separatorSettings.textSeparators.between = { type: 'Single', text: '' };
}

/** A paragraph with a space before and after it, in twips. The paragraphs after it take the same. */
const spacedText = (text: string, before: number, after: number) =>
  `\\pard\\sb${before}\\sa${after}\\pardirnatural\n${text}`;

const HEAD = '# T\n\n';
const LISTED = `${LIST}${listItem(1, 0, BULLET, 'a')}${listItem(1, 0, BULLET, 'b')}${PLAIN}`;
const TIGHT = `one${PARA}two`;
const GAP = `one${PARA}${PARA}two`;

/** The texts of items that a file comes in over. */
const ITEMS = {
  tight: TIGHT,
  'with a line of space after each paragraph': spacedText(TIGHT, 0, 240),
  'with a line of space before each paragraph': spacedText(TIGHT, 240, 0),
  'with 14 points after each paragraph': spacedText(TIGHT, 0, 280),
  'with an empty paragraph first': `${PARA}${TIGHT}`,
  'with empty paragraphs that have space': spacedText(`one${PARA}${PARA}${PARA}two`, 0, 240),
  'with a list between empty paragraphs': `${spacedText(`one${PARA}${PARA}`, 0, 240)}${LISTED}${PARA}${PARA}two`,
};

const FILES = [
  'one\n\ntwo',
  'one\n\n\ntwo',
  'zero\n\none\n\ntwo\n\nthree\n',
  'two\n\none',
  'one\n\nmid\n\n\nTwo x',
  '* a\n* b\n\n* a\n* b',
  'one\n\n* a\n* b\n\ntwo',
  '> q\n\none',
  '<b>\nx\n</b>\n\n\none',
  '| a |\n| :----- |\n| c |\n\none',
];

/** Takes a file in over a text that the style Own can stand in, which the format gives a space. */
const overOwn = (own: Partial<FormatStyleModel>, text: string, file: string) =>
  asideTrip(
    (format) => {
      spaced(format);
      format.styles!.push({ name: 'Own', id: 'F-OWN', type: 'Para+Char', ...own });
    },
    text,
    HEAD + file,
    { styles: ['S-OWN'] },
    undefined,
    [{ name: 'Own', id: 'S-OWN', type: 'Para' }],
  );

const inOwn = (text: string) => `<$Scr_Ps::0>${text}<!$Scr_Ps::0>`;
const TWO_AFTER = { format: field('\\pard\\sa480 x') };
const TWO_BEFORE = { format: field('\\pard\\sb480 x') };
const NONE = { format: field('x') };

/** What the ingest says of an item that ends in a line break, after a line of the file. */
const endsInBreak = (at: number) =>
  `a.md: The compile writes a line break after line ${at} that the file does not have, since the text of the item ends in one.`;

/** What the ingest says of the empty lines inside a list, by the line of the list. */
const gapsLeft = (line: number) =>
  `a.md: The empty lines inside the list on line ${line} do not come in, since the compile writes none there. Turn on paragraph spacing in the format's conversion to plain text to keep them.`;

/** A list of one item. */
const oneItem = (text: string) => `${LIST}${listItem(1, 0, BULLET, text)}${PLAIN}`;

describe('the empty lines of a file that comes in over an item outside the Draft', () => {
  for (const [name, format, compile] of [
    ['spaced', spaced],
    ['single', single],
    ['converted', bare, converting],
    ['spaced and converted', spaced, converting],
    ['single and converted', single, converting],
  ] as const) {
    it.each(Object.entries(ITEMS))(
      `come in as in a new item, in the ${name} format, over a text %s`,
      async (_, text) => {
        for (const own of FILES) {
          const file = `${HEAD}${own}`;
          const { again, left } = await asideTrip(format, text, file, {}, compile);
          const fresh = await ingestTrip(format, file, compile);
          expect([file, fresh.again]).toContain(again);
          expect(again === file || fresh.otherwise.length > 0).toBe(true);
          expect(left).toEqual(again === file ? [] : fresh.left);
        }
      },
    );
  }

  it('give a paragraph that no one changed its line back, beside new ones', async () => {
    const file = `${HEAD}New first\n\naside words\n\nNew last\n`;
    const { again, spaces } = await asideTrip(spaced, 'aside words', file);
    expect(again).toBe(file);
    expect(spaces).toEqual([
      ['New first', undefined, 0, 12],
      ['aside words', undefined, 0, 12],
      ['New last', undefined, 0, 12],
    ]);
  });

  it('leave the space of a paragraph that writes them', async () => {
    const around = await asideTrip(spaced, spacedText(TIGHT, 0, 280), `${HEAD}one\n\nnew\n\ntwo\n`);
    expect(around.spaces).toEqual([
      ['one', undefined, 0, 14],
      ['new', undefined, 0, 14],
      ['two', undefined, 0, 14],
    ]);
    const before = await asideTrip(spaced, spacedText(TIGHT, 280, 0), `${HEAD}one\n\ntwo`);
    expect(before.spaces).toEqual([
      ['one', undefined, 14, 0],
      ['two', undefined, 14, 0],
    ]);
  });

  it('go by the size of the text of the paragraph, where it has its own', async () => {
    const text = `\\pard\\sa240\\pardirnatural\n\\fs48 one${PARA}\\fs24 two${PARA}three`;
    const file = `${HEAD}one\n\n\ntwo\n\nthree`;
    const { again, spaces } = await asideTrip(spaced, text, file);
    expect(again).toBe(file);
    // Two empty lines beside text of 24 points, and one beside text of 12.
    expect(spaces.map(([own, , , after]) => [own, after])).toEqual([
      ['one', 48],
      ['two', 12],
      ['three', 0],
    ]);
  });

  it('leave the empty paragraphs that write them, and take the others out', async () => {
    const same = await asideTrip(spaced, GAP, `${HEAD}one\n\ntwo`);
    expect(same.spaces.map(([text]) => text)).toEqual(['one', '', 'two']);
    const fewer = await asideTrip(spaced, `one${PARA}${PARA}${PARA}two`, `${HEAD}one\n\ntwo`);
    expect(fewer.spaces.map(([text]) => text)).toEqual(['one', '', 'two']);
    expect(fewer.again).toBe(`${HEAD}one\n\ntwo`);
    const plain = await asideTrip(bare, `one${PARA}${PARA}${PARA}two`, `${HEAD}one\n\ntwo`);
    expect(plain.again).toBe(`${HEAD}one\n\ntwo`);
  });

  it('stand before the first text where the item has empty paragraphs there', async () => {
    const text = `${PARA}${PARA}one`;
    const held = await asideTrip(spaced, text, `${HEAD}\none`);
    expect(held.again).toBe(`${HEAD}\none`);
    expect(held.spaces.map(([own]) => own)).toEqual(['', 'one']);
    expect((await asideTrip(spaced, text, `${HEAD}one`)).again).toBe(`${HEAD}one`);
  });

  it('are empty paragraphs after a quote, whose own space would write its mark on them', async () => {
    const quote = `\\pard\\sa240\\pardirnatural\nq${PARA}`;
    const text = `<$Scr_Ps::0>${quote}<!$Scr_Ps::0>\\pard\\sa0\\pardirnatural\none`;
    const file = `${HEAD}> q\n\none`;
    const { again, spaces } = await asideTrip(spaced, text, file, { styles: [STYLES.blockQuote] });
    expect(again).toBe(file);
    expect(spaces.map(([own, , , after]) => [own, after])).toEqual([
      ['q', 0],
      ['', 0],
      ['one', 0],
    ]);
  });

  it('name those after a quote that no space can write', async () => {
    const { again, otherwise } = await ingestTrip(spaced, `${HEAD}> q\n\n\n* a\n* b`);
    expect(again).toBe(`${HEAD}> q\n\n* a\n* b`);
    expect(otherwise).toEqual([
      'The compile leaves out empty lines before 1 block, the first on line 6.',
    ]);
  });

  it('leave a tight list tight where text with a space of its own comes after a table', async () => {
    const file = `* a\n* b\n\n| a | b |\n| :----- | :----- |\n| 1 | 2 |\n\nx\n\ny`;
    expect((await ingestTrip(spaced, file)).again).toBe(file);
  });

  it('take the style off a paragraph that the file has without its marks', async () => {
    const styled = `<$Scr_Ps::0>one<!$Scr_Ps::0>`;
    const item = { styles: [STYLES.heading] };
    for (const own of ['one', 'two', '* a\n* b']) {
      const { again, spaces } = await asideTrip(spaced, styled, `${HEAD}${own}`, item);
      expect(again).toBe(`${HEAD}${own}`);
      expect(spaces[0]![1]).toBeUndefined();
    }
  });

  it('part the items of a list by their space, or by an empty paragraph', async () => {
    const loose = `${HEAD}* a\n\n* b`;
    const tight = `${HEAD}* a\n* b`;
    const parted = `${LIST}${listItem(1, 0, BULLET, 'a')}${PLAIN}${PARA}${LIST}${listItem(1, 0, BULLET, 'b')}`;
    for (const text of [LISTED, parted]) {
      expect((await asideTrip(spaced, text, loose)).again).toContain('* a\n\n* b');
      expect((await asideTrip(spaced, text, tight)).again).toContain('* a\n* b');
      expect((await asideTrip(single, text, tight)).again).toContain('* a\n* b');
    }
  });

  it('are named inside a list only where the item has no empty paragraph for one', async () => {
    const parted = `${oneItem('a')}${PARA}${oneItem('b')}`;
    const file = `${HEAD}* a\n\n* b`;
    const kept = await asideTrip(single, parted, file);
    expect([kept.again.trimEnd(), kept.left]).toEqual([file, [endsInBreak(5)]]);
    const lost = await asideTrip(single, LISTED, file);
    expect(lost.left).toContain(gapsLeft(3));
    const more = await asideTrip(single, parted, `${file}\n\n* c`);
    expect(more.left).toContain(gapsLeft(3));
    expect((await asideTrip(single, '', file)).left).toEqual([gapsLeft(3)]);
  });

  it('are named where the item ends in a line break that the file does not have', async () => {
    for (const format of [spaced, single, bare]) {
      const ended = await asideTrip(format, `one${PARA}`, `${HEAD}one`);
      expect([ended.again, ended.left]).toEqual([`${HEAD}one\n`, [endsInBreak(3)]]);
      const last = await asideTrip(format, `one${PARA}`, `${HEAD}one\n\n> q`);
      expect(last.left).toEqual([endsInBreak(5)]);
    }
    expect((await asideTrip(spaced, `one${PARA}`, `${HEAD}one\n`)).left).toEqual([]);
  });

  it('come in as empty paragraphs beside a style whose space the format sets', async () => {
    const after = await overOwn(TWO_AFTER, `${inOwn('one')}${PARA}two`, 'one\n\n\n\ntwo');
    expect(after.again).toBe(`${HEAD}one\n\n\n\ntwo`);
    expect(after.spaces.map(([text, style]) => [text, style])).toEqual([
      ['one', 'Own'],
      ['', undefined],
      ['two', undefined],
    ]);
    const none = await overOwn(NONE, `${inOwn('one')}${PARA}two`, 'one\n\ntwo');
    expect([none.again, none.left]).toEqual([`${HEAD}one\n\ntwo`, []]);
    const before = await overOwn(TWO_BEFORE, `two${PARA}${inOwn('one')}`, 'two\n\n\n\none\n');
    expect(before.again).toBe(`${HEAD}two\n\n\n\none\n`);
  });

  it('are named where the format gives a style more of them than the file has', async () => {
    const line =
      'a.md: The compile writes more empty lines after line 3 than the file has, since the format sets the space of the style "Own".';
    const after = await overOwn(TWO_AFTER, `${inOwn('one')}${PARA}two`, 'one\n\ntwo');
    expect([after.again, after.left]).toEqual([`${HEAD}one\n\n\ntwo`, [line]]);
    const before = await overOwn(TWO_BEFORE, `two${PARA}${inOwn('one')}`, 'two\n\none\n');
    expect([before.again, before.left]).toEqual([`${HEAD}two\n\n\none\n`, [line]]);
  });

  it('take the style off a list item where the format sets the space of the style', async () => {
    const item = listItem(1, 0, BULLET, 'a');
    const styled = `${LIST}${item.replace(`}a`, `}${inOwn('a')}`)}${listItem(1, 0, BULLET, 'b')}`;
    const { spaces } = await overOwn(NONE, styled, '* a\n\n* b\n');
    expect(spaces).toEqual([
      ['a', undefined, 0, 12],
      ['b', undefined, 0, 0],
    ]);
  });

  it('take the style off an item of a tight list where the style has more of them', async () => {
    const styled = `${LIST}${listItem(1, 0, BULLET, 'a').replace('}a', `}${inOwn('a')}`)}${listItem(1, 0, BULLET, 'b')}`;
    const { again, spaces } = await overOwn(TWO_AFTER, styled, '* a\n* b\n');
    expect(again).toContain('* a\n* b');
    expect(spaces[0]).toEqual(['a', undefined, 0, 0]);
  });

  it('stay in the run of a style that holds them', async () => {
    const quote = { prefix: '> Note:\n', paraPrefix: '> ', ...NONE };
    const file = '> Note:\n> one\n> \n> two\n';
    for (const text of ['one', inOwn(`one${PARA}two`), inOwn(`one${PARA}${PARA}two`)]) {
      const { again, spaces, otherwise } = await overOwn(quote, text, file);
      expect(again).toBe(`${HEAD}> Note:\n> one\n\n> two\n`);
      expect(otherwise).toEqual([
        'Line 5 is a quote mark alone after text in the style Own. The compile does not write that mark.',
      ]);
      expect(spaces.map(([words, style]) => [words, style])).toEqual([
        ['one', 'Own'],
        ['', 'Own'],
        ['two', 'Own'],
      ]);
    }
  });
});
