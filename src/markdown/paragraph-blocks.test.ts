import { describe, expect, it } from 'vite-plus/test';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import { styleRoles } from './style-mapping.ts';
import {
  joined,
  keptBlock,
  paragraphBlocks,
  paragraphsMarkdown,
  shapeOf,
} from './paragraph-blocks.ts';

const roles = styleRoles({ styles: [] });

const line = (text: string, style?: string): WrittenParagraph => ({
  ...(style === undefined ? {} : { style }),
  text: [{ text }],
});

describe('paragraphsMarkdown', () => {
  it('shows what paragraphs are, by their roles, and a heading by its own level', () => {
    const markdown = paragraphsMarkdown(
      [
        { ...line('head', 'Heading 2'), level: 2 },
        line('named only', 'Heading 3'),
        { ...line('level only'), level: 4 },
        line('said', 'Block Quote'),
        line('x = 1', 'Code Block'),
        { ...line('item'), list: { ordered: false, level: 0 } },
        {
          text: [
            { text: 'a', bold: true },
            { text: 'b', italic: true },
            { text: 'c', style: 'Code Span' },
            { text: 'd', link: { kind: 'address', address: 'https://a.b' } },
            { text: 'e' },
            { text: LINE_BREAK },
            { text: 'f' },
          ],
        },
      ],
      roles,
    );
    expect(markdown).toContain('## head');
    expect(markdown).toContain('\nnamed only\n');
    expect(markdown).toContain('#### level only');
    expect(markdown).toContain('> said');
    expect(markdown).toContain('```\nx = 1\n```');
    expect(markdown).toContain('* item');
    expect(markdown).toContain('**a***b*`c`[d](https://a.b)e');
  });
});

describe('the spaces at the edges of bold and italic text', () => {
  it('shows them outside the marks, with no character references', () => {
    const markdown = paragraphsMarkdown(
      [
        { text: [{ text: 'bold ', bold: true }, { text: 'text' }] },
        { text: [{ text: 'x' }, { text: '\tboth \t', bold: true, italic: true }, { text: 'end' }] },
        { text: [{ text: 'a' }, { text: ' ', italic: true }, { text: 'b' }] },
        { text: [{ text: 'kept\u00a0', bold: true }, { text: 'apart' }] },
      ],
      roles,
    );
    expect(markdown).toBe('**bold** text\n\nx\t**_both_** \tend\n\na b\n\n**kept**\u00a0apart\n');
  });

  it('keeps them as they are in code and in a link', () => {
    const [block] = paragraphBlocks(
      [
        {
          text: [
            { text: ' x ', bold: true, style: roles.codeSpan },
            { text: 'link ', link: { kind: 'address', address: 'https://example.com' } },
          ],
        },
      ],
      roles,
    );
    expect(block!.atoms).toEqual([
      { value: ' x ', bold: true, code: true },
      { value: 'link ', link: 'https://example.com' },
    ]);
  });
});

describe('shapeOf', () => {
  it('gives a table cell its place, and a fence its language', () => {
    const cell = { table: 0, row: 0, column: 1, part: 0 };
    expect(shapeOf({ ...line('x'), cell }, roles)).toEqual({
      kind: 'cell',
      row: 0,
      column: 1,
      part: 0,
    });
    expect(shapeOf(line('x'), roles)).toEqual({ kind: 'paragraph' });
    const style = `${roles.code} ts`;
    const fenced = { ...roles, languages: { [style]: true } };
    expect(shapeOf(line('x', style), fenced)).toEqual({ kind: 'code', language: 'ts' });
  });
});

describe('joined', () => {
  it('joins atoms of one look, and keeps a note or a new line apart', () => {
    const note = { value: '', note: true as const };
    expect(joined([{ value: 'a' }, { value: 'b' }, note, { value: 'c', bold: true }])).toEqual([
      { value: 'ab' },
      note,
      { value: 'c', bold: true },
    ]);
  });
});

describe('keptBlock', () => {
  it('makes a block once for a paragraph while its roles stay the same', () => {
    const paragraph = line('kept');
    const [block] = paragraphBlocks([paragraph], roles);
    expect(keptBlock(paragraph, roles)).toBe(block);
    expect(keptBlock(paragraph, { ...roles, quote: 'Other' })).not.toBe(block);
  });
});
