/** The line breaks at the end of a paragraph, which Markdown has no way to show. */
import { describe, expect, it } from 'vite-plus/test';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import { markdownParagraphs } from './markdown-form.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { readMarkdown } from './read-markdown.ts';
import { styleRoles } from './style-mapping.ts';

const roles = styleRoles({ styles: [] });

const BELOW: WrittenParagraph = { text: [{ text: 'below' }] };

/** A paragraph before another, in Markdown and back, after a change to the Markdown. */
function changed(paragraph: WrittenParagraph, change: (markdown: string) => string) {
  const before = [paragraph, BELOW];
  const markdown = paragraphsMarkdown(before, roles);
  return {
    before,
    markdown,
    after: markdownParagraphs(readMarkdown(change(markdown)), before, roles),
  };
}

const below = (markdown: string) => markdown.replace('below', 'later');

const wordsOf = (paragraphs: WrittenParagraph[]) =>
  paragraphs.map(({ text }) => text.map((piece) => piece.text).join(''));

const one = (more: object = {}) => [{ text: `one${LINE_BREAK}`, ...more }];

describe('the line breaks at the end of a paragraph', () => {
  it.each<[string, WrittenParagraph, string]>([
    ['a paragraph', { text: one() }, 'one\n'],
    ['one with two', { text: [{ text: `one${LINE_BREAK.repeat(2)}` }] }, 'one\n'],
    ['bold text', { text: one({ bold: true }) }, '**one**\n'],
    ['a heading', { text: one(), level: 1 }, '# one\n'],
    ['a list item', { text: one(), list: { ordered: false, level: 0 } }, '* one\n'],
    ['a cell', { text: one(), cell: { table: 0, row: 0, column: 0, part: 0 } }, '| one |\n'],
  ])('show nowhere, and stay as another paragraph changes: %s', (_name, paragraph, shown) => {
    const { before, markdown, after } = changed(paragraph, below);
    expect(markdown.startsWith(shown)).toBe(true);
    expect(after[0]).toBe(before[0]);
    expect(wordsOf(after)[1]).toBe('later');
  });

  it('stay in a paragraph that holds nothing else, which Markdown does not show', () => {
    const { before, after } = changed({ text: [{ text: LINE_BREAK }] }, below);
    expect(after[0]).toBe(before[0]);
    expect(wordsOf(after)).toEqual([LINE_BREAK, 'later']);
  });

  it('stay as the words of the paragraph change', () => {
    const { after } = changed({ text: one() }, (markdown) => markdown.replace('one', 'one two'));
    expect(wordsOf(after)).toEqual([`one two${LINE_BREAK}`, 'below']);
  });

  it('go with a paragraph that goes', () => {
    const { after } = changed({ text: one() }, (markdown) => markdown.replace('one', ''));
    expect(after).toEqual([BELOW]);
  });

  it('show in code, where Markdown has them', () => {
    const code = { ...roles, code: 'Code Block' };
    const paragraph = { text: one(), style: 'Code Block' };
    expect(paragraphsMarkdown([paragraph], code)).toBe('```\none\n\n```\n');
    const markdown = '```\none two\n```\n';
    expect(wordsOf(markdownParagraphs(readMarkdown(markdown), [paragraph], code))).toEqual([
      'one two',
    ]);
  });
});
