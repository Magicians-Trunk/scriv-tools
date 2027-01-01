/** The depth of list items and blocks that the Markdown of an item can't show. */
import { describe, expect, it } from 'vite-plus/test';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { markdownParagraphs } from './markdown-form.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { readMarkdown } from './read-markdown.ts';
import type { StyleRoles } from './style-mapping.ts';

const ROLES: StyleRoles = {
  headings: {},
  quote: 'Quote',
  code: 'Code',
  languages: {},
  codeSpan: 'Code Span',
};

const item = (text: string, level: number): WrittenParagraph => ({
  text: [{ text }],
  list: { ordered: false, level },
});

/** What an item holds after its Markdown, with an edit, comes in again. */
function again(before: WrittenParagraph[], edit: (markdown: string) => string = (each) => each) {
  const markdown = edit(paragraphsMarkdown(before, ROLES));
  return markdownParagraphs(readMarkdown(markdown), before, ROLES);
}

/** An inner item after text at the top, a quote in an item with text above it, and an item under that. */
const BEFORE: WrittenParagraph[] = [
  item('a', 0),
  { text: [{ text: 'raw' }] },
  item('b', 1),
  { text: [] },
  { text: [{ text: 'raw too' }] },
  { text: [{ text: 'q' }], style: 'Quote in List 2' },
  item('c', 0),
];

describe('a depth that Markdown does not show', () => {
  it('stays where the Markdown did not change', () => {
    expect(again(BEFORE)).toEqual(BEFORE);
  });

  it('stays where only the words changed', () => {
    const now = again(BEFORE, (text) => text.replace('* b', '* bb').replace('> q', '> qq'));
    expect(now.map(({ list, style }) => [list?.level, style])).toEqual(
      BEFORE.map(({ list, style }) => [list?.level, style]),
    );
  });

  it('goes where the Markdown says another', () => {
    const now = again([item('a', 0), item('b', 0)], (text) => text.replace('* b', '  * b'));
    expect(now.map(({ list }) => list?.level)).toEqual([0, 1]);
  });
});
