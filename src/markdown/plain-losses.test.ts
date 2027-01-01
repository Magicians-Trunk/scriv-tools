import { describe, expect, it } from 'vite-plus/test';
import { blank, compiled } from '../../test/ingested-folder.ts';
import { plainly } from '../../test/plain-ingest.ts';
import { plainLosses } from './plain-losses.ts';

const NONE: ReadonlyMap<number, unknown> = new Map();

describe('what a file loses as it comes in with no classification', () => {
  it.each([
    ['a footnote with italics', 'a[^1]\n\n[^1]: b *c*\n', ['The footnote on line 3 comes in as']],
    ['a footnote with no reference', 'a\n\n[^1]: b\n', ['The footnote on line 3 does not come in']],
    [
      'a definition with no reference',
      '[a][b]\n\n[b]: c\n\n[d]: e\n',
      ['The link definition on line 5'],
    ],
    ['a heading with bold text', '# a **b**\n', ['The heading on line 1 comes in without']],
    ['a link with a title', '> [a](b "c")\n', ['A link in the block on line 1']],
    ['two quotes in a row', '> a\n\n> b\n', ['The quote on line 3 joins the one before it.']],
    ['two code blocks', '```\na\n```\n\n```\nb\n```\n', ['The code block on line 5 joins']],
    ['two quotes in a list item', '* a\n\n  > b\n\n  > c\n', []],
    ['two tables', '| a |\n| - |\n| b |\n\n| c |\n| - |\n| d |\n', []],
    ['a list from 5', 'a\n\n5. b\n', ['A numbered list in the block on line 3 starts at']],
    [
      'a second numbered list inside a list, and one from 3',
      '* a\n  1. b\n* c\n  1. d\n\ne\n\n* f\n\n  3. g\n',
      [
        'A second numbered list inside the list on line 1',
        'A numbered list in the block on line 8',
      ],
    ],
    ['none', '# a\n\n*b* [c](d)[^1]\n\n* e\n\n[^1]: f\n', []],
  ])('is named: %s', (_, text, losses) => {
    expect(plainLosses(text, NONE, {})).toEqual(
      losses.map((loss) => expect.stringContaining(loss)),
    );
  });

  it('leaves out a block that comes in as it stands, and one after it', () => {
    const text = '> a\n\n> b\n\n> c\n';
    expect(plainLosses(text, new Map([[5, []]]), {})).toEqual([]);
  });

  it('has no numbers of a list in a compile that writes its own', () => {
    expect(plainLosses('5. a\n\n   * b\n', NONE, { listNumbers: 'own' })).toEqual([]);
  });

  it('comes with the file’s path from an ingest', async () => {
    const held = await blank({ 'a.md': '> a\n\n> b\n', 'b.md': 'b\n' });
    const { left } = await plainly(held, 'GitHub');
    expect(left).toEqual(['a.md: The quote on line 3 joins the one before it.']);
    expect((await plainly(await blank({ 'b.md': 'b\n' }), 'GitHub')).left).toBeUndefined();
  });

  it.each([
    ['a quote of two paragraphs in a list item', '* a\n\n    > b\n    >\n    > c\n\n* d\n'],
    ['a list item that starts with a list', '* - a\n  - b\n\n* c\n'],
    ['an alert in a list item', '* a\n\n    > [!NOTE]\n    > b\n\n* c\n'],
    ['two tables', '| a |\n| :----- |\n| b |\n\n| c |\n| :----- |\n| d |\n'],
  ])('has nothing of a block that compiles as it is: %s', async (_, text) => {
    const held = await blank({ 'a.md': text });
    expect(await plainly(held, 'GitHub')).toMatchObject({ problems: [] });
    expect((await compiled(held))['a.md']!.trim()).toBe(text.trim());
  });
});
