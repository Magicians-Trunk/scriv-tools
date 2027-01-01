/** How the lists of a document count, and how far in the blocks of their items go. */
import { describe, expect, it } from 'vite-plus/test';
import { markup, text } from '../compile/output.ts';
import type { OutputNode } from '../compile/output.ts';
import { heldColumns } from './held-indent.ts';
import { ListCounts } from './list-counts.ts';
import type { MarkdownStyle } from './markdown-style.ts';
import type { NamedStyle } from './paragraph-styles.ts';
import type { BuiltParagraph } from './paragraph-frames.ts';
import { LIST_ITEM_BREAK } from './resolve-markup.ts';

const NUMBER = { level: 0, marker: '1.', format: 0 };
const BULLET = { level: 1, marker: '•', format: 23 };

const paragraph = (...nodes: OutputNode[]): BuiltParagraph => ({
  nodes,
  deleted: false,
  open: { paragraph: undefined, character: undefined },
  suffixesBefore: [],
  leftAsWritten: [],
});

/** The marks of a numbered item, a paragraph in a style, an inner item and a numbered item. */
function marksAround(style: MarkdownStyle, block: string | undefined, canStand = false) {
  const counts = new ListCounts(style);
  const first = counts.item(NUMBER, paragraph(), false)[0];
  counts.block(block, canStand);
  const inner = counts.item(BULLET, paragraph(), false)[0];
  return [first, inner, counts.item({ ...NUMBER, startAt: 2 }, paragraph(), true)[0]];
}

describe('ListCounts', () => {
  it('goes on after a block that an item holds, and after raw markup', () => {
    const style = { listIndent: 'marker', listNumbers: 'own' } as const;
    const goesOn = [markup('1. '), markup('   * '), markup('2. ')];
    expect(marksAround(style, 'Code Block in List')).toEqual(goesOn);
    expect(marksAround(style, 'Raw Markup', true)).toEqual(goesOn);
  });

  it('ends at any other paragraph', () => {
    expect(marksAround({ listIndent: 'marker' }, undefined)[1]).toEqual(markup('  * '));
  });

  it('counts from 1 after a block, as Scrivener does, where the style says so', () => {
    const counts = new ListCounts();
    counts.item(NUMBER, paragraph(), false);
    expect(counts.item(NUMBER, paragraph(), true)[0]).toEqual(markup('2. '));
    counts.block('Code Block in List', false);
    expect(counts.item(NUMBER, paragraph(), false)[0]).toEqual(markup('1. '));
  });

  it('puts each more paragraph of an item under its words', () => {
    const counts = new ListCounts({ listIndent: 'marker' });
    const run: OutputNode = {
      kind: 'run',
      open: '',
      close: '',
      children: [text('b'), text(LIST_ITEM_BREAK)],
    };
    const nodes = counts.item(NUMBER, paragraph(text('a'), text(LIST_ITEM_BREAK), run), false);
    expect(nodes.slice(1)).toEqual([
      text('a'),
      text('\n\n   '),
      { ...run, children: [text('b'), text('\n\n   ')] },
    ]);
  });
});

describe('heldColumns', () => {
  const held: NamedStyle = {
    name: 'Code Block in List',
    style: {
      prefix: '    ```\n',
      suffix: '\n    ```',
      paraPrefix: '    ',
      deleteText: false,
      paragraphOnly: true,
      rawMarkup: true,
    },
  };
  const levels = [{ numbered: true, count: 1 }];

  it('puts a block as far in as an item under the one that holds it', () => {
    expect(heldColumns(held, levels, { listIndent: 'marker' }).style).toMatchObject({
      prefix: '   ```\n',
      suffix: '\n   ```',
      paraPrefix: '   ',
    });
  });

  it('puts a block under an item that is raw markup as far in as its lists and one more level', () => {
    const inner = { ...held, name: 'Code Block in List 2' };
    inner.style = {
      ...held.style,
      prefix: '        ```\n',
      suffix: '\n        ```',
      paraPrefix: '        ',
    };
    expect(heldColumns(inner, levels, { listIndent: 'marker' }).style.paraPrefix).toBe(
      ' '.repeat(7),
    );
  });

  it.each([
    ['the lists go in by four spaces', held, levels, undefined],
    ['no item stands above it', held, [], { listIndent: 'marker' as const }],
    [
      'it is in no list',
      { ...held, name: 'Code Block' },
      levels,
      { listIndent: 'marker' as const },
    ],
  ])('leaves a style as it is where %s', (_, named, above, style) => {
    expect(heldColumns(named, above, style)).toEqual(named);
  });
});
