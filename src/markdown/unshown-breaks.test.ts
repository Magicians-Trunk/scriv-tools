/** What a table cell and code hold that their Markdown has no way to show: breaks, looks and notes. */
import { describe, expect, it } from 'vite-plus/test';
import type { Inline } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import { markdownParagraphs } from './markdown-form.ts';
import { HIDDEN_NOTE } from './markdown-pieces.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { readMarkdown } from './read-markdown.ts';
import { styleRoles } from './style-mapping.ts';

const roles = { ...styleRoles({ styles: [] }), code: 'Code Block', codeSpan: 'Code' };

const BELOW: WrittenParagraph = { text: [{ text: 'below' }] };

const cell = (...text: Inline[]): WrittenParagraph => ({
  text,
  cell: { table: 0, row: 0, column: 0, part: 0 },
});

const code = (...text: Inline[]): WrittenParagraph => ({ text, style: 'Code Block' });

const broken = (...lines: string[]): Inline => ({ text: lines.join(LINE_BREAK) });

/** Paragraphs before another, in Markdown and back, after a change to the Markdown. */
function changed(paragraphs: WrittenParagraph[], change: (markdown: string) => string) {
  const before = [...paragraphs, BELOW];
  const markdown = paragraphsMarkdown(before, roles);
  return { markdown, after: markdownParagraphs(readMarkdown(change(markdown)), before, roles) };
}

/** What each paragraph but the last says, after a change to the Markdown. */
const wordsAfter = (paragraphs: WrittenParagraph[], change: (markdown: string) => string) =>
  changed(paragraphs, change)
    .after.slice(0, -1)
    .map(({ text }) => text.map((piece) => piece.text).join(''));

const below = (markdown: string) => markdown.replace('below', 'later');

describe('a table cell with a line break', () => {
  it.each<[string, WrittenParagraph, string]>([
    ['between words', cell(broken('one', 'two')), '| one two |\n'],
    ['two between words', cell(broken('one', '', 'two')), '| one  two |\n'],
    ['at its start', cell(broken('', 'one')), '| one |\n'],
    ['at its end, before a space', cell(broken('one', ' ')), '| one |\n'],
    ['alone', cell(broken('', '')), '| |\n'],
    ['in bold', cell({ ...broken('one', 'two'), bold: true }), '| **one** **two** |\n'],
  ])(
    'shows a space or nothing, and stays as another paragraph changes: %s',
    (_name, was, shown) => {
      const { markdown, after } = changed([was], below);
      expect(markdown.startsWith(shown)).toBe(true);
      expect(after[0]).toBe(was);
    },
  );

  it.each([
    ['between words', ['one', 'two'], ['uno', 'two']],
    ['at its start', ['', 'one'], ['', 'uno']],
    ['at its end', ['one', ''], ['uno', '']],
  ])('keeps it as its words change: %s', (_name, was, now) => {
    const after = wordsAfter([cell(broken(...was))], (markdown) => markdown.replace('one', 'uno'));
    expect(after).toEqual([now.join(LINE_BREAK)]);
  });

  it('keeps it in a cell that moves, with no words', () => {
    const second = { ...cell(broken('', '')), cell: { table: 0, row: 1, column: 0, part: 0 } };
    const after = wordsAfter([cell({ text: 'one' }), second], (markdown) =>
      markdown.replace('| - |\n', '| - |\n| new |\n'),
    );
    expect(after.filter((words) => words === LINE_BREAK)).toHaveLength(1);
  });

  it('loses it with the last of its words', () => {
    expect(
      wordsAfter([cell(broken('one', ''))], (markdown) => markdown.replace('one', '')),
    ).toEqual(['']);
  });
});

describe('a code paragraph with a line break', () => {
  it.each<[string, WrittenParagraph[]]>([
    ['between words', [code(broken('one', 'two')), code({ text: 'three' })]],
    ['two between words', [code(broken('one', '', 'two'))]],
    ['at its start', [code(broken('', 'one'))]],
    ['at its end', [code(broken('one', '')), code({ text: 'three' })]],
    ['alone', [code({ text: 'one' }), code(broken('', '')), code({ text: 'three' })]],
  ])('stays one paragraph as another changes: %s', (_name, paragraphs) => {
    const { after } = changed(paragraphs, below);
    expect(after.slice(0, -1)).toEqual(paragraphs);
    for (const [at, paragraph] of paragraphs.entries()) {
      expect(after[at]).toBe(paragraph);
    }
  });

  it.each([
    ['a word of a line', 'one', 'one more', ['one more', 'two']],
    ['the whole of a line', 'one', 'uno', ['uno', 'two']],
    ['a line between', 'one\n', 'one\nnew\n', ['one', 'new', 'two']],
    ['a line taken out', 'one\n', '', ['two']],
  ])('keeps its other lines as this changes: %s', (_name, from, to, lines) => {
    const after = wordsAfter([code(broken('one', 'two')), code({ text: 'three' })], (markdown) =>
      markdown.replace(from, to),
    );
    expect(after).toEqual([lines.join(LINE_BREAK), 'three']);
  });

  it('is two paragraphs once its lines are in two fences', () => {
    const after = wordsAfter([code(broken('one', 'two'))], (markdown) =>
      markdown.replace('one\n', 'one\n```\n\nbetween\n\n```\n'),
    );
    expect(after).toEqual(['one', 'between', 'two']);
  });
});

describe('what code holds that a fence does not show', () => {
  const link = { kind: 'address', address: 'https://a.x' } as const;
  const foot: Inline = { text: 'foot', note: 'footnote' };

  it.each<[string, Inline]>([
    ['bold', { text: 'two', bold: true }],
    ['a link', { text: 'two', link }],
    ['a code span', { text: 'two', style: 'Code' }],
    ['a footnote', foot],
    ['an annotation', { text: 'hm', note: 'annotation' }],
  ])('stays as another paragraph changes: %s', (_name, piece) => {
    const was = code({ text: 'one ' }, piece, { text: ' end' });
    expect(changed([was], below).after[0]).toBe(was);
  });

  it.each<[string, Inline]>([
    ['bold', { text: 'two', bold: true }],
    ['a link', { text: 'two', link }],
    ['a footnote', foot],
  ])('stays as the words beside it change: %s', (_name, piece) => {
    const was = code({ text: 'one ' }, piece, { text: ' end' });
    const { after } = changed([was], (markdown) => markdown.replace('one', 'one more'));
    expect(after[0]).toEqual(code({ text: 'one more ' }, piece, { text: ' end' }));
  });

  it('stops a change to the words of a footnote, which a fence shows as code', () => {
    const was = code({ text: 'one ' }, foot);
    expect(() => changed([was], (markdown) => markdown.replace('foot', 'fxoot'))).toThrow(
      HIDDEN_NOTE,
    );
  });
});
