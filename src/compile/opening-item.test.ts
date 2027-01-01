import { describe, expect, it } from 'vite-plus/test';
import { BoundText } from '../rtf/bound-text.ts';
import { openingItem, openingText } from './opening-item.ts';

/** The item that opens a text, whose headings `One` and `Two` are of the items 1 and 2. */
function opens(text: string): string | undefined {
  const starts = ['# One', '# Two'].map((heading) => ({ start: text.indexOf(heading) }));
  const held = starts.flatMap((each, at) =>
    each.start === -1 ? [] : [[`${at + 1}`, each] as const],
  );
  return openingItem(text, new Map(held));
}

describe('the item that opens a file', () => {
  it.each([
    ['the first heading', '# One\n\nText.\n\n# Two\n', '1'],
    ['the first in the file, not in the list', '# Two\n\n# One\n', '2'],
    ['one after front matter', '---\nname: x\n---\n\n# One\n', '1'],
    ['one after a comment', '<!-- made\nby hand -->\n\n# One\n', '1'],
    ['one after the definition of a link', '[a]: a.md\n\n# One\n', '1'],
  ])('is %s', (_, text, item) => {
    expect(opens(text)).toBe(item);
  });

  it.each([
    ['text comes first', 'Text.\n\n# One\n'],
    ['HTML that shows comes first', '<p>Text</p>\n\n# One\n'],
    ['text shows beside a comment', '<!-- a --> Text.\n\n# One\n'],
    ['no item has a heading', 'Text.\n'],
  ])('is none where %s', (_, text) => {
    expect(opens(text)).toBeUndefined();
  });
});

describe('the text that opens a file', () => {
  const TEXT = 'Own text.\n\n## Typed\n';
  const source = { kind: 'source', item: '1', paragraph: 0, start: 0, end: 9 } as const;
  const title = { kind: 'heading', heading: '1', part: 'title', start: 11, end: 19 } as const;

  it('is the item of the first text', () => {
    const next = { ...source, item: '2', start: 11, end: 19 };
    expect(openingText(new BoundText(TEXT, [next, source]))).toBe('1');
  });

  it.each(['| a | b |\n| - | - |\n| c | d |\n', '| - | - |\n| a | b |\n'])(
    'is the item of the first cell of a table: %j',
    (table) => {
      const start = table.indexOf('a');
      const cell = { ...source, start, end: start + 1 };
      expect(openingText(new BoundText(table, [cell]))).toBe('1');
    },
  );

  it.each([
    ['the file has no text of an item', new BoundText('# One\n')],
    ['the item has a title in the file', new BoundText(TEXT, [source, title])],
    ['other text comes first', new BoundText(TEXT, [{ ...source, start: 11, end: 19 }])],
  ])('is none where %s', (_, file) => {
    expect(openingText(file)).toBeUndefined();
  });
});
