import { describe, expect, it } from 'vite-plus/test';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { readMarkdownParts } from './markdown-parts.ts';
import { markdownWithRefused, takeMarkdown } from './markdown-taken.ts';
import type { TakeOptions } from './markdown-taken.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { styleRoles } from './style-mapping.ts';

const roles = styleRoles({ styles: [] });
const line = (text: string, style?: string): WrittenParagraph => ({
  ...(style === undefined ? {} : { style }),
  text: [{ text }],
});
const NOTE = { text: 'a comment', note: 'annotation' as const };
const PLACE = '![note](scrivener:note)';

const take = (markdown: string, before: WrittenParagraph[] = [], options?: TakeOptions) =>
  takeMarkdown(readMarkdownParts(markdown), before, roles, options);

/** The words of each paragraph. */
const wordsOf = (paragraphs: WrittenParagraph[]) =>
  paragraphs.map(({ text }) => text.map((piece) => piece.text).join(''));

/** What a document takes: the words of its paragraphs, and the source of what stays out. */
function outcome(markdown: string, before?: WrittenParagraph[], options?: TakeOptions) {
  const { paragraphs, refused } = take(markdown, before, options);
  return { words: wordsOf(paragraphs), refused: refused.map(({ source }) => source) };
}

/** A place in the first row of a table. */
const cell = (table: number, column: number) => ({ table, row: 0, column, part: 0 });

/** A paragraph in a cell of a table, by its row, its column and its place in the cell. */
const inCell = (
  row: number,
  column: number,
  part = 0,
  alignment?: 'center' | 'right',
): WrittenParagraph => ({
  text: [{ text: `${row}${column}` }],
  cell: { table: 0, row, column, part },
  ...(alignment && { alignment }),
});

describe('Markdown that a document takes in part', () => {
  it.each([
    ['a rule', '***'],
    ['HTML in a line', 'one <b>two</b>'],
    ['a block of HTML', '<div>\nhi\n</div>'],
    ['a list in a quote', '> * a'],
    ["an item's comment", '<!-- item A-1 -->'],
    ["an item's sealed comment", '<!-- item A-1 abc -->'],
    ['a place with no note', `one ${PLACE}`],
    ['a footnote that nothing names', '[^1]: said'],
    ['a link definition that nothing names', '[site]: https://example.com'],
  ])('takes the rest around %s, which stays out with why', (_what, source) => {
    const markdown = `first\n\n${source}\n\nlast\n`;
    const { paragraphs, refused } = take(markdown);
    expect(wordsOf(paragraphs)).toEqual(['first', 'last']);
    expect(refused).toMatchObject([{ source, start: 7, end: 7 + source.length }]);
    expect(refused[0]!.reason).not.toBe('');
  });

  it('takes a list around a line that one of its items holds, which stays out with why', () => {
    const { paragraphs, refused } = take('* a\n\n  ---\n\n* b\n');
    expect(paragraphs).toMatchObject([
      { text: [{ text: 'a' }], list: { level: 0 } },
      { text: [{ text: 'b' }], list: { level: 0 } },
    ]);
    expect(refused).toMatchObject([{ source: '---' }]);
  });

  it('takes code in a list item in the style for it', () => {
    const { paragraphs, refused } = take('* a\n\n  ```\n  b\n  ```\n');
    expect(paragraphs).toMatchObject([
      { text: [{ text: 'a' }], list: { level: 0 } },
      { text: [{ text: 'b' }], style: 'Code Block in List' },
    ]);
    expect(refused).toEqual([]);
  });

  it('lines up the columns of a table as its alignment row says, and shows that row', () => {
    const before = [
      inCell(0, 0, 0, 'center'),
      inCell(0, 1),
      inCell(1, 0, 0, 'center'),
      inCell(1, 1),
    ];
    const markdown = paragraphsMarkdown(before, roles);
    expect(markdown).toBe('| 00 | 01 |\n| :-: | - |\n| 10 | 11 |\n');
    const shown = readMarkdownParts(markdown);
    expect(take(markdown, before, { shown }).paragraphs).toEqual(before);
    const turned = markdown.replace('| :-: | - |', '| - | -: |');
    expect(take(turned, before, { shown }).paragraphs).toMatchObject([
      { alignment: 'left' },
      { alignment: 'right' },
      { alignment: 'left' },
      { alignment: 'right' },
    ]);
  });

  it('shows how a column lines up by the last paragraph of its first cell', () => {
    const cells = [
      inCell(0, 0),
      inCell(0, 0, 1, 'right'),
      inCell(0, 1, 0, 'right'),
      inCell(0, 1, 1),
    ];
    expect(paragraphsMarkdown(cells, roles)).toContain('| -: | - |');
  });

  it('takes out a picture whose name the Markdown no longer has', () => {
    const shot = { text: 'shot', note: 'picture' as const };
    const before: WrittenParagraph[] = [{ text: [{ text: 'one ' }, shot] }];
    const shown = readMarkdownParts(paragraphsMarkdown(before, roles));
    expect(take('one\n', before, { shown })).toEqual({
      paragraphs: [{ text: [{ text: 'one' }] }],
      refused: [],
    });
    const refused = take(`***\n\n${paragraphsMarkdown(before, roles)}`, before, { shown });
    expect(markdownWithRefused(refused.paragraphs, roles, refused.refused)).toBe(
      '***\n\none ![shot](scrivener:note)\n',
    );
    expect(take('one ![other](scrivener:note)\n', before, { shown }).refused[0]?.reason).toContain(
      'holds no picture "other"',
    );
  });

  it('takes the words where the paragraph lost a picture since the Markdown showed it', () => {
    const shown = readMarkdownParts('one ![shot](scrivener:note)\n');
    expect(outcome('one more\n', [line('one')], { shown })).toEqual({
      words: ['one more'],
      refused: [],
    });
  });

  it('keeps the paragraph whose picture the Markdown still has, where another one went', () => {
    const shot = { text: 'shot', note: 'picture' as const };
    const leaf = { text: 'leaf', note: 'picture' as const, size: { width: 4, height: 6 } };
    const before: WrittenParagraph[] = [
      { text: [{ text: 'one ' }, shot] },
      { style: 'Caption', text: [{ text: 'two ' }, leaf] },
    ];
    const shown = readMarkdownParts(paragraphsMarkdown(before, roles));
    const taken = take('Else ![leaf](scrivener:note)\n', before, { shown });
    expect(taken.refused).toEqual([]);
    expect(taken.paragraphs).toEqual([{ style: 'Caption', text: [{ text: 'Else ' }, leaf] }]);
  });

  it("goes on from Markdown that held an item's comment, which stayed out", () => {
    const shown = readMarkdownParts('one\n\n<!-- item A-1 -->\n');
    expect(outcome('one more\n', [line('one')], { shown })).toEqual({
      words: ['one more'],
      refused: [],
    });
  });

  it('keeps the looks that Markdown does not show on the words that stay', () => {
    const looks = { style: 'Emphasis', underline: true as const, bold: true as const };
    const before: WrittenParagraph[] = [{ text: [{ text: 'one two ', ...looks }, { text: 'x' }] }];
    const shown = paragraphsMarkdown(before, roles);
    expect(take(shown.replace('x', 'y'), before)).toEqual({
      paragraphs: [{ text: [{ text: 'one two ', ...looks }, { text: 'y' }] }],
      refused: [],
    });
  });

  it('keeps the paragraph that a part stands for, and takes it again once the part is mended', () => {
    const before = [line('first'), line('the second one', 'Caption'), line('last')];
    const broken = take('first!\n\nthe second <b>one</b>\n\nlast!\n', before);
    expect(broken.paragraphs).toEqual([line('first!'), before[1], line('last!')]);
    expect(broken.refused).toMatchObject([{ at: 1, over: [1] }]);
    const mended = take('first!\n\nthe second one!\n\nlast!\n', broken.paragraphs);
    expect(mended).toEqual({
      paragraphs: [line('first!'), line('the second one!', 'Caption'), line('last!')],
      refused: [],
    });
    const gone = take('first!\n\nlast!\n', broken.paragraphs);
    expect(wordsOf(gone.paragraphs)).toEqual(['first!', 'last!']);
  });

  it('keeps each paragraph of a list or table that a change breaks, and numbers the tables', () => {
    const before: WrittenParagraph[] = [
      line('start'),
      { ...line('north'), cell: cell(0, 0) },
      { ...line('south'), cell: cell(0, 1) },
      line('end'),
    ];
    const { paragraphs, refused } = take(
      'start\n\n| x |\n| - |\n\nmiddle\n\n| north | <i>south</i> |\n| - | - |\n\nend\n',
      before,
    );
    expect(wordsOf(paragraphs)).toEqual(['start', 'x', 'middle', 'north', 'south', 'end']);
    expect(paragraphs.map((each) => each.cell?.table)).toEqual([
      undefined,
      0,
      undefined,
      1,
      1,
      undefined,
    ]);
    expect(refused).toMatchObject([{ at: 3, over: [3, 4] }]);
  });

  it('keeps the empty paragraphs around one that stays, and takes none that went with it', () => {
    const before = [line('a'), line('gone'), line('zebra'), line('yak'), { text: [] }, line('z')];
    const { paragraphs } = take('a\n\n***\n\nz\n', before);
    expect(paragraphs).toEqual(before);
  });

  it('stops only the second of two fences that would join', () => {
    const fence = '```\ncode\n```';
    expect(outcome(`one\n\n${fence}\n\n${fence}\n\ntwo\n`)).toEqual({
      words: ['one', 'code', 'two'],
      refused: [fence],
    });
  });

  it('holds a footnote that only a part that stays out names, and takes one that both name', () => {
    expect(outcome('one <b>[^1]\n\ntwo\n\n[^1]: said\n')).toEqual({
      words: ['two'],
      refused: ['one <b>[^1]', '[^1]: said'],
    });
    expect(outcome('one <b>[^1]\n\ntwo[^1]\n\n[^1]: said\n')).toEqual({
      words: ['twosaid'],
      refused: ['one <b>[^1]'],
    });
  });

  it('stays out with a footnote that a project cannot hold, or that names another', () => {
    const coded = 'one[^1]\n\ntwo\n\n[^1]: said\n\n    ```\n    code\n    ```';
    expect(outcome(coded).words).toEqual(['two']);
    expect(outcome(coded).refused).toHaveLength(2);
    const nested = outcome('one[^1]\n\ntwo\n\n[^1]: see[^2]\n\n[^2]: more');
    expect(nested).toEqual({
      words: ['two'],
      refused: ['one[^1]', '[^1]: see[^2]', '[^2]: more'],
    });
  });

  it('stays out where a save found why, until its source changes', () => {
    const known = new Map([['![x](a.png)', 'a.png has no size this can read.']]);
    expect(take('one\n\n![x](a.png)\n', [], { known }).refused).toMatchObject([
      { source: '![x](a.png)', reason: 'a.png has no size this can read.' },
    ]);
    expect(outcome('one\n\n![x](b.png)\n', [], { known }).refused).toEqual([]);
  });
});

describe('a note that Markdown shows only as a place', () => {
  const before = [line('first'), { text: [{ text: 'one ' }, NOTE] }, line('last')];

  it('stays with its paragraph where the Markdown leaves its place out', () => {
    const { paragraphs, refused } = take('first!\n\none\n\nlast\n', before);
    expect(paragraphs).toEqual([line('first!'), before[1], line('last')]);
    expect(refused).toMatchObject([{ source: 'one', reason: expect.stringContaining('removes') }]);
  });

  it('stays where the Markdown leaves its whole paragraph out, and marks where it was', () => {
    const { paragraphs, refused } = take('first!\n\nlast\n', before);
    expect(paragraphs).toEqual([line('first!'), before[1], line('last')]);
    expect(refused).toMatchObject([{ source: '', start: 6, end: 6 }]);
    const only = take('', [before[1]!]);
    expect(only.paragraphs).toEqual([before[1]]);
    expect(only.refused).toMatchObject([{ source: '', start: 0, end: 0 }]);
  });

  it('is settled once the place is back', () => {
    const stopped = take('first\n\none\n\nlast\n', before);
    const settled = take(`first\n\none ${PLACE}\n\nlast\n`, stopped.paragraphs);
    expect(settled).toEqual({ paragraphs: before, refused: [] });
  });
});

describe('a note or picture that the person typed in Markdown', () => {
  it.each([
    ['annotation', '![aside](scrivener:annotation)', '![asides](scrivener:annotation)'],
    ['preserved', '![aside](scrivener:preserved)', '![asides](scrivener:preserved)'],
    ['picture', '![x](a.png)', '![x](b.png)'],
  ])('can change or go, as its words show: %s', (_kind, source, changed) => {
    const typed = readMarkdownParts(`one ${source}\n`);
    const { paragraphs } = takeMarkdown(typed, [line('one')], roles);
    const next = (markdown: string) => take(markdown, paragraphs, { shown: typed });
    for (const markdown of [`one more ${source}\n`, `one ${changed}\n`, 'one\n', '']) {
      expect(next(markdown).refused).toEqual([]);
    }
    expect(wordsOf(next('one\n').paragraphs)).toEqual(['one']);
  });

  it('names no paragraph where the document did not take it', () => {
    const typed = readMarkdownParts('one\n\n![x](a.png)\n');
    expect(outcome('one more\n', [line('one')], { shown: typed })).toEqual({
      words: ['one more'],
      refused: [],
    });
  });

  it.each([
    ['HTML in a line', '<b>x</b> <i>y</i>'],
    ['a block of HTML', '</b>'],
    ['a longer block of HTML', '<div>\n<i>x</i>\n</div>'],
  ])('stays as it is once %s comes apart from it', (_what, html) => {
    const source = 'one ![aside](scrivener:annotation)';
    const { paragraphs } = take(`${source}\n`, [line('one')]);
    const joined = readMarkdownParts(`${html}\n${source}\n`);
    expect(outcome(joined.markdown, paragraphs)).toEqual({
      words: ['one aside'],
      refused: [`${html}\n${source}`],
    });
    expect(outcome(`${html}\n\n${source}\n`, paragraphs, { shown: joined })).toEqual({
      words: ['one aside'],
      refused: [html],
    });
  });

  it('is left out as before where a part that has no place shows only its place', () => {
    const holding = [{ text: [{ text: 'one ' }, NOTE] }];
    const joined = readMarkdownParts(`<b>x</b>\none ${PLACE}![p](https://example.com/p.png)\n`);
    const { paragraphs, refused } = take('<b>x</b>\n\none\n', holding, { shown: joined });
    expect(paragraphs).toEqual(holding);
    expect(refused.map(({ source }) => source)).toEqual(['<b>x</b>', 'one']);
  });

  it('goes alone, and leaves one that shows only as a place', () => {
    const holding = [{ text: [{ text: 'one ' }, NOTE] }];
    const typed = readMarkdownParts(`one ${PLACE}![b](scrivener:annotation)\n`);
    const { paragraphs } = takeMarkdown(typed, holding, roles);
    expect(take(`one ${PLACE}\n`, paragraphs, { shown: typed })).toEqual({
      paragraphs: holding,
      refused: [],
    });
    expect(take('one\n', paragraphs, { shown: typed }).refused).toHaveLength(1);
  });
});

describe('paragraphs as Markdown with what stays out', () => {
  it('writes each part that stays out in the place it was typed, and reads the same', () => {
    const before = [line('first'), line('the second one'), line('last')];
    const markdown = '***\n\nfirst\n\nthe second <b>one</b>\n\nlast\n\n<i>end</i>\n';
    const { paragraphs, refused } = take(markdown, before);
    expect(paragraphs).toEqual(before);
    expect(markdownWithRefused(paragraphs, roles, refused)).toBe(markdown);
  });

  it('keeps each part that stays out where the paragraphs changed since', () => {
    const { refused } = take('one\n\ntwo\n\n***\n', []);
    expect(markdownWithRefused([line('other')], roles, refused)).toBe('other\n\n***\n');
    expect(markdownWithRefused([], roles, refused)).toBe('***\n');
  });

  it('writes nothing for a paragraph that the Markdown left out, which shows again', () => {
    const before = [{ text: [{ text: 'one ' }, NOTE] }];
    const { paragraphs, refused } = take('', before);
    expect(markdownWithRefused(paragraphs, roles, refused)).toBe(paragraphsMarkdown(before, roles));
  });
});

/** An item of a list of bullets. */
const item = (text: string, level: number, style?: string): WrittenParagraph => ({
  ...line(text, style),
  list: { ordered: false, level },
});

describe('an inner item in no style that goes out', () => {
  it.each([
    ['takes the style of the list', 'Bullets'],
    ['takes none from a list that has none', undefined],
  ])('%s', (_, style) => {
    const before = [item('a', 0, style), item('b', 1), item('c', 0, style)];
    const { paragraphs } = take('* a\n* b\n* c\n', before);
    expect(paragraphs.map((each) => each.style)).toEqual([style, style, style]);
  });
});

/** What a text is once its Markdown changes. */
function typedOver(before: WrittenParagraph[], change: (markdown: string) => string) {
  const markdown = paragraphsMarkdown(before, roles);
  return take(change(markdown), before, { shown: readMarkdownParts(markdown) }).paragraphs;
}

describe('the empty last lines of a text that a person types Markdown over', () => {
  const EMPTY: WrittenParagraph = { text: [] };
  const LINED = [line('a'), EMPTY];
  const NOTED: WrittenParagraph = { text: [{ text: 'a' }, { text: 'said', note: 'footnote' }] };

  it.each<[string, WrittenParagraph[], (markdown: string) => string, WrittenParagraph[]]>([
    ['stay with no change', [line('a'), EMPTY, EMPTY], (text) => text, [line('a'), EMPTY, EMPTY]],
    ['take words', LINED, (text) => `${text}b`, [line('a'), line('b')]],
    ['take a point', [item('a', 0), EMPTY], (text) => `${text}* b`, [item('a', 0), item('b', 0)]],
    [
      'stand under words typed before them',
      LINED,
      (text) => text.replace('a', 'a\n\nb'),
      [line('a'), line('b'), EMPTY],
    ],
    ['go by their line breaks', LINED, (text) => text.slice(0, -1), [line('a')]],
    ['come by their line breaks', [line('a')], (text) => `${text}\n`, LINED],
    [
      'stay as the words before them go',
      [line('a'), line('b'), EMPTY],
      (text) => text.replace('b', ''),
      [line('a'), EMPTY, EMPTY],
    ],
    [
      'stay above words in the last one',
      [line('a'), EMPTY, EMPTY],
      (text) => `${text}b`,
      [line('a'), EMPTY, line('b')],
    ],
    [
      'give words their style',
      [line('a'), { text: [], style: 'Body' }],
      (text) => `${text}b`,
      [line('a'), line('b', 'Body')],
    ],
    [
      'give a point none',
      [line('a'), { text: [], style: 'Body' }],
      (text) => `${text}* b`,
      [line('a'), { ...item('b', 0), spaceBefore: 0, spaceAfter: 0 }],
    ],
    ['stay above the words of a footnote', [NOTED, EMPTY], (text) => text, [NOTED, EMPTY]],
    ['stay where all the words go', LINED, (text) => text.replace('a', ''), [EMPTY, EMPTY]],
    [
      'take words where there are no others',
      [EMPTY, EMPTY],
      (text) => `${text}a`,
      [EMPTY, line('a')],
    ],
    ['stay where the Markdown is empty', [EMPTY], (text) => text, [EMPTY]],
  ])('%s', (_, before, change, after) => {
    expect(typedOver(before, change)).toEqual(after);
  });

  it('keep a part that the document does not take in its place', () => {
    const markdown = paragraphsMarkdown([...LINED, EMPTY], roles);
    const shown = readMarkdownParts(markdown);
    const { paragraphs, refused } = take(`${markdown}***`, [...LINED, EMPTY], { shown });
    expect(paragraphs).toEqual(LINED);
    expect(refused.map(({ at }) => at)).toEqual([2]);
    expect(markdownWithRefused(paragraphs, roles, refused)).toContain('***');
  });
});
