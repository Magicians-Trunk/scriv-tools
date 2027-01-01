import { describe, expect, it } from 'vite-plus/test';
import { readMarkdown } from './read-markdown.ts';
import { blocksOf, markdownTree } from './markdown-tree.ts';
import type { Atom, Block } from './markdown-tree.ts';
import { markdownRoot, writeMarkdown } from './markdown-write.ts';

const text = (value: string) => [{ value }];

/** Struck words in bold. */
const bold = (value: string): Atom => ({ value, strike: true, bold: true });

/** A table cell's paragraph as a block. */
const cell = (row: number, column: number, part: number, value: string): Block => ({
  kind: 'text',
  shape: { kind: 'cell', row, column, part },
  atoms: text(value),
});

/** An item of a numbered list, with the number that it starts a list at. */
const numbered = (value: string, start?: number): Block => ({
  kind: 'text',
  shape: { kind: 'list', ordered: true, level: 0, ...(start === undefined ? {} : { start }) },
  atoms: text(value),
});

describe('writeMarkdown', () => {
  it('writes a level Markdown cannot reach under the deepest there is', () => {
    const atoms = text('deep');
    const blocks: Block[] = [
      { kind: 'text', shape: { kind: 'list', ordered: false, level: 0 }, atoms: text('top') },
      { kind: 'text', shape: { kind: 'list', ordered: false, level: 3 }, atoms },
    ];
    expect(readMarkdown(writeMarkdown(blocks))).toMatchObject([
      { shape: { level: 0 } },
      { shape: { level: 1 } },
    ]);
  });

  it.each([
    '1. a\n   ```sh\n   x\n\n   y\n   ```\n   After.\n2. b\n   * c\n     > q\n   * d\n3. e\n',
    '3. a\n4. b\n',
    '* a\n  1. b\n  2. c\n',
    '* a\n  > b\n\n  > c\n',
  ])('writes each block of a list item in its item: %j', (markdown) => {
    expect(writeMarkdown(readMarkdown(markdown))).toBe(markdown);
  });

  it('writes a block of a list item with no item above it at the top', () => {
    const quote: Block = { kind: 'text', shape: { kind: 'quote', inList: 1 }, atoms: text('q') };
    expect(writeMarkdown([quote])).toBe('> q\n');
  });

  it('starts a list again where an item says another number than the next', () => {
    const blocks = [numbered('a'), numbered('b', 2), numbered('c', 7)];
    expect(readMarkdown(writeMarkdown(blocks))).toMatchObject([
      { shape: { level: 0 } },
      { shape: { level: 0 } },
      { shape: { level: 0, start: 7 } },
    ]);
  });

  it("writes an item's comment, with its seal when it has one", () => {
    expect(writeMarkdown([{ kind: 'item', item: 'A-1', seal: '0f' }])).toBe(
      '<!-- item A-1 0f -->\n',
    );
  });

  it('writes table cells by row, and the paragraphs of one cell on one line', () => {
    const markdown = writeMarkdown([
      cell(0, 0, 0, 'a'),
      cell(0, 1, 0, 'b'),
      cell(0, 1, 1, 'c'),
      cell(1, 0, 0, 'd'),
    ]);
    expect(markdown).toBe('| a | b<br>c |\n| - | - |\n| d | |\n');
  });

  it('writes one backslash before a bar in the code of a cell, as a read of it gives back', () => {
    const block: Block = {
      kind: 'text',
      shape: { kind: 'cell', row: 0, column: 0, part: 0 },
      atoms: [{ value: String.raw`a\|b`, code: true }],
    };
    const markdown = writeMarkdown([block]);
    expect(markdown).toBe('| `a\\|b` |\n| - |\n');
    const [table] = markdownTree(markdown).children;
    expect(blocksOf(table!, new Map())).toEqual([block]);
  });

  it('writes links to one address side by side as one link', () => {
    const atoms: Atom[] = [
      { value: 'one ', link: 'https://a.example' },
      { value: 'two', link: 'https://a.example', bold: true },
    ];
    expect(writeMarkdown([{ kind: 'text', shape: { kind: 'paragraph' }, atoms }])).toBe(
      '[one **two**](https://a.example)\n',
    );
  });

  it.each([
    [
      'at their start',
      [{ value: 'go to ' }, { value: '~/garden', strike: true }, { value: ' now' }],
    ],
    ['at the start of a paragraph', [{ value: '~/garden', strike: true }, { value: ' is it' }]],
    ['in their middle', [{ value: 'a ' }, { value: 'b~~~c', strike: true }]],
    ['at their end', [{ value: 'a ' }, { value: 'b~', strike: true }, { value: ' c' }]],
    ['three times at their start', [{ value: '~~~a', strike: true }, { value: ' b' }]],
    [
      'before them, at the start',
      [{ value: '~~~* a ' }, { value: '~', strike: true }, ...text('b')],
    ],
    ['after a star', [{ value: 'a ' }, { value: '*~', strike: true }, { value: ' b' }]],
    ['in bold alone', [{ value: 'a ' }, { value: '~', strike: true }, bold('~'), { value: ' b' }]],
  ] satisfies [string, Atom[]][])('keeps struck words with a tilde %s', (_where, atoms) => {
    const blocks: Block[] = [
      { kind: 'text', shape: { kind: 'paragraph' }, atoms },
      { kind: 'text', shape: { kind: 'paragraph' }, atoms: text('below') },
    ];
    expect(readMarkdown(writeMarkdown(blocks))).toEqual(blocks);
  });

  it.each([
    ['see ~/garden', 'see ~/garden\n'],
    ['took ~5 days', 'took ~5 days\n'],
    ['a~~~b', 'a\\~\\~\\~b\n'],
  ])('escapes the tildes of plain %s only next to another', (value, markdown) => {
    const blocks: Block[] = [{ kind: 'text', shape: { kind: 'paragraph' }, atoms: text(value) }];
    expect(writeMarkdown(blocks)).toBe(markdown);
    expect(readMarkdown(markdown)).toEqual(blocks);
  });
});

describe('markdownRoot', () => {
  it('puts the nodes after each run of blocks after it, and the footnotes last', () => {
    const atoms = [{ value: 'said', note: true as const, footnote: true as const }];
    const root = markdownRoot([
      {
        blocks: [{ kind: 'text', shape: { kind: 'paragraph' }, atoms }],
        after: [{ type: 'thematicBreak' }],
      },
    ]);
    expect(root.children.map(({ type }) => type)).toEqual([
      'paragraph',
      'thematicBreak',
      'footnoteDefinition',
    ]);
  });
});
