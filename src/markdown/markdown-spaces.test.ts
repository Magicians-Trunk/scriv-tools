import { describe, expect, it } from 'vite-plus/test';
import { readBlocks, readMarkdownParts, rereadMarkdown } from './markdown-parts.ts';
import { markdownTree } from './markdown-tree.ts';
import { readMarkdown } from './read-markdown.ts';
import type { Atom, TextBlock } from './markdown-tree.ts';
import type { BlockShape } from './style-mapping.ts';
import { writeMarkdown } from './markdown-write.ts';

const block = (atoms: Atom[], shape: BlockShape = { kind: 'paragraph' }): TextBlock => ({
  kind: 'text',
  shape,
  atoms,
});

/** Blocks written as Markdown, and that Markdown read back as each block's atoms. */
function roundTrip(blocks: TextBlock[]) {
  const markdown = writeMarkdown(blocks);
  const read = readMarkdown(markdown).map((each) => (each.kind === 'text' ? each.atoms : []));
  return { markdown, read };
}

describe('writing the spaces at the end of a line', () => {
  it('writes them as they are at the end of a paragraph, a heading, a quote and a list item', () => {
    const blocks = [
      block([{ value: 'On my way! ' }]),
      block([{ value: 'Heading\t' }], { kind: 'heading', depth: 2 }),
      block([{ value: 'said ' }], { kind: 'quote' }),
      block([{ value: 'item  ' }], { kind: 'list', ordered: false, level: 0 }),
    ];
    const { markdown, read } = roundTrip(blocks);
    expect(markdown).toBe('On my way! \n\n## Heading\t\n\n> said \n\n* item  \n');
    expect(read).toEqual(blocks.map(({ atoms }) => atoms));
  });

  it('writes them as they are after a mark, and reads them back as text of their own', () => {
    const atoms: Atom[] = [{ value: 'bold', bold: true }, { value: ' ' }];
    const { markdown, read } = roundTrip([block(atoms)]);
    expect(markdown).toBe('**bold** \n');
    expect(read).toEqual([atoms]);
  });

  it('writes a heading that ends with a hash as Markdown reads it, with no closing sequence', () => {
    const atoms: Atom[] = [{ value: 'C #  ' }];
    const { markdown, read } = roundTrip([block(atoms, { kind: 'heading', depth: 1 })]);
    expect(markdown).toBe('# C \\#  \n');
    expect(read).toEqual([atoms]);
  });

  it('writes them as they are in a nested list item and after a footnote', () => {
    const blocks = [
      block([{ value: 'top' }], { kind: 'list', ordered: false, level: 0 }),
      block([{ value: 'inner ' }], { kind: 'list', ordered: false, level: 1 }),
      block([{ value: 'a' }, { value: 'note ', note: true, footnote: true }, { value: ' ' }]),
    ];
    const { markdown, read } = roundTrip(blocks);
    expect(markdown).toBe('* top\n  * inner \n\na[^1] \n\n[^1]: note \n');
    expect(read).toEqual(blocks.map(({ atoms }) => atoms));
  });

  it('writes spaces inside a line as Markdown writes them', () => {
    const atoms: Atom[] = [{ value: 'one ' }, { value: 'two', italic: true }];
    expect(roundTrip([block(atoms)]).markdown).toBe('one *two*\n');
  });

  it('keeps a reference for spaces alone on a line, which a blank line would lose', () => {
    const alone = block([{ value: ' ' }]);
    const afterBreak = block([{ value: 'a' }, { value: '\n', line: true }, { value: ' ' }]);
    const { markdown, read } = roundTrip([alone, afterBreak]);
    expect(markdown).toBe('&#x20;\n\na\\\n&#x20;\n');
    expect(read).toEqual([alone.atoms, afterBreak.atoms]);
  });
});

describe('reading the spaces at the end of a line', () => {
  it('keeps them as the text of the paragraph, where its text ends', () => {
    const tree = markdownTree('One  \n\n**Two**\t\n');
    expect(tree.children).toMatchObject([
      {
        type: 'paragraph',
        children: [{ type: 'text', value: 'One  ', position: { end: { offset: 5 } } }],
      },
      {
        type: 'paragraph',
        children: [
          { type: 'strong' },
          {
            type: 'text',
            value: '\t',
            position: { start: { offset: 14 }, end: { offset: 15 } },
          },
        ],
      },
    ]);
  });

  it('reads them the same when it reads only the part that changed', () => {
    const was = readMarkdownParts('one\n\ntwo\n\nthree\n');
    const now = 'one\n\ntwo \n\nthree\n';
    expect(readBlocks(rereadMarkdown(was, now))).toEqual(readMarkdown(now));
    expect(readMarkdown(now)[1]).toMatchObject({ atoms: [{ value: 'two ' }] });
  });

  it('reads an empty heading, and a closing sequence, as Markdown does', () => {
    expect(readMarkdown('##  \n\n## Head ## \n')).toEqual([
      { kind: 'text', shape: { kind: 'heading', depth: 2 }, atoms: [] },
      { kind: 'text', shape: { kind: 'heading', depth: 2 }, atoms: [{ value: 'Head' }] },
    ]);
  });
});
