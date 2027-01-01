import { describe, expect, it } from 'vite-plus/test';
import { readMarkdown } from './read-markdown.ts';

/** Each block's level in its list, and its words. */
const itemsOf = (markdown: string) =>
  readMarkdown(markdown).map((block) =>
    block.kind === 'text' && block.shape.kind === 'list'
      ? [block.shape.level, block.atoms.map(({ value }) => value).join('')]
      : block,
  );

describe('a list item begun with one dash under the words of another', () => {
  it.each([
    ['* a\n  -', [[0, 'a\n-']]],
    ['* a\n  - ', [[0, 'a\n- ']]],
    [
      '* a *b*\n  -\n* c',
      [
        [0, 'a b\n-'],
        [0, 'c'],
      ],
    ],
    [
      '* a\n  * b\n    -',
      [
        [0, 'a'],
        [1, 'b\n-'],
      ],
    ],
  ])('is text there until it has words: %j', (markdown, items) => {
    expect(itemsOf(markdown)).toEqual(items);
  });

  it('is an item once it has words', () => {
    expect(itemsOf('* a\n  - b')).toEqual([
      [0, 'a'],
      [1, 'b'],
    ]);
  });

  it.each(['* a\n  --', '* a\n  =', '* # a', '* #'])(
    'leaves every other heading in a list refused: %j',
    (markdown) => {
      expect(() => readMarkdown(markdown)).toThrow('A list item in a project has its words first');
    },
  );

  it('leaves a heading outside a list as it is', () => {
    expect(readMarkdown('a\n-')).toMatchObject([{ shape: { kind: 'heading', depth: 2 } }]);
  });
});
