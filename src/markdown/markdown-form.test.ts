import { describe, expect, it } from 'vite-plus/test';
import { markdownParagraphs } from './markdown-form.ts';
import { paragraphsMarkdown } from './paragraph-blocks.ts';
import { readMarkdown } from './read-markdown.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import { styleRoles } from './style-mapping.ts';
import { shownPlaces } from './shown-places.ts';

const roles = styleRoles({ styles: [] });

const line = (text: string, style?: string): WrittenParagraph => ({
  ...(style === undefined ? {} : { style }),
  text: [{ text }],
});

/** A document's lines of words. */
const paragraphLines = (paragraphs: WrittenParagraph[]) =>
  paragraphs.map(({ text }) =>
    text
      .filter(({ note }) => !note)
      .map((piece) => piece.text)
      .join(''),
  );

const edited = (paragraphs: WrittenParagraph[], change: (markdown: string) => string) =>
  markdownParagraphs(
    readMarkdown(change(paragraphsMarkdown(paragraphs, roles))),
    paragraphs,
    roles,
  );

/** The pieces of a paragraph whose Markdown takes in a new picture at an address. */
const withPicture = (address: string) =>
  edited([line('one')], () => `one ![](${address})`)[0]!.text;

describe('the Markdown form', () => {
  it('keeps the style of a paragraph whose words change, when the style means nothing in Markdown', () => {
    const [caption] = edited([line('a caption', 'Caption')], (markdown) => `${markdown.trim()}!\n`);
    expect(caption).toEqual(line('a caption!', 'Caption'));
  });

  it('turns marks into the styles they mean, and back', () => {
    expect(edited([line('one')], (text) => `# ${text}`)).toEqual([
      { ...line('one', 'Heading 1'), level: 1 },
    ]);
    const heading = { ...line('one', 'Heading 1'), level: 1 };
    expect(edited([heading], (text) => text.replace('# ', ''))).toEqual([line('one')]);
    expect(edited([line('one')], (text) => `> ${text}`)).toEqual([line('one', 'Block Quote')]);
    expect(edited([line('one')], (text) => `\`\`\`\n${text}\`\`\`\n`)).toEqual([
      line('one', 'Code Block'),
    ]);
    expect(edited([line('one')], (text) => `1. ${text}`)).toEqual([
      { ...line('one'), list: { ordered: true, level: 0 } },
    ]);
  });

  it('keeps what Markdown cannot say: a style, a character style and an empty paragraph', () => {
    const paragraphs = [
      line('aside', 'Aside'),
      { text: [] },
      { text: [{ text: 'one ' }, { text: 'two', style: 'Mark' }] },
    ];
    const after = edited(paragraphs, (text) => text.replace('one', 'uno'));
    expect(after[0]).toEqual(line('aside', 'Aside'));
    expect(after[1]).toEqual({ text: [] });
    expect(after[2]?.text.at(-1)).toEqual({ text: 'two', style: 'Mark' });
  });

  it('fills the empty paragraphs under a heading with new words, in order, in their style', () => {
    const heading = { ...line('Setup', 'Heading 1'), level: 1 };
    const paragraphs = [heading, { style: 'Body', text: [] }, { text: [] }, heading];
    const after = edited(paragraphs, (text) =>
      text.replace('# Setup\n', '# Setup\n\nfirst\n\n* second\n\nthird\n'),
    );
    expect(after).toEqual([
      heading,
      line('first', 'Body'),
      { text: [{ text: 'second' }], list: { ordered: false, level: 0 } },
      line('third'),
      heading,
    ]);
  });

  it('fills no empty paragraph that follows words, nor one past what new words there are', () => {
    const heading = { ...line('Setup', 'Heading 1'), level: 1 };
    const paragraphs = [line('words'), { text: [] }, heading, { text: [] }, { text: [] }];
    const after = edited(paragraphs, (text) => `${text.replace('words', 'words\n\nmore')}\nnew\n`);
    expect(after).toEqual([
      line('words'),
      { text: [] },
      line('more'),
      heading,
      line('new'),
      { text: [] },
    ]);
  });

  it('keeps a character style on the words it was on, after an emoji', () => {
    const paragraphs = [{ text: [{ text: 'a😀 ' }, { text: 'two', style: 'Mark' }] }];
    const [after] = edited(paragraphs, (text) => text.replace('a', 'b'));
    expect(after?.text).toEqual([{ text: 'b😀 ' }, { text: 'two', style: 'Mark' }]);
  });

  it('keeps superscript, which it does not show, on the words that stay', () => {
    const raised = { text: '2', script: 'super' as const };
    const [after] = edited([{ text: [{ text: 'x' }, raised] }], (text) => text.replace('x', 'y'));
    expect(after?.text).toEqual([{ text: 'y' }, raised]);
  });

  it('shows struck-through text as ~~, in a table cell too, and reads it back', () => {
    const paragraphs: WrittenParagraph[] = [
      { text: [{ text: 'Strike', strike: true }, { text: ' it' }] },
      { text: [{ text: 'Strike', strike: true }], cell: { table: 0, row: 0, column: 0, part: 0 } },
      { text: [{ text: 'b' }], cell: { table: 0, row: 0, column: 1, part: 0 } },
    ];
    const markdown = paragraphsMarkdown(paragraphs, roles);
    expect(markdown).toBe('~~Strike~~ it\n\n| ~~Strike~~ | b |\n| - | - |\n');
    expect(markdownParagraphs(readMarkdown(markdown), paragraphs, roles)).toEqual(paragraphs);
  });

  it('strikes text that gains ~~ and leaves text that loses it, and keeps one tilde a tilde', () => {
    const paragraphs = [line('one two'), { text: [{ text: 'gone', strike: true as const }] }];
    const after = edited(paragraphs, (text) =>
      text.replace('two', '~~two~~ ~three').replace('~~gone~~', 'gone'),
    );
    expect(after.map(({ text }) => text)).toEqual([
      [{ text: 'one ' }, { text: 'two', strike: true }, { text: ' ~three' }],
      [{ text: 'gone' }],
    ]);
  });

  it('joins struck runs side by side, so that they read back as they were', () => {
    const paragraphs: WrittenParagraph[] = [
      {
        text: [
          { text: 'a', strike: true },
          { text: 'b', strike: true, bold: true },
          { text: 'c', strike: true, italic: true },
        ],
      },
    ];
    const markdown = paragraphsMarkdown(paragraphs, roles);
    expect(markdown).toBe('~~a**b***c*~~\n');
    expect(markdownParagraphs(readMarkdown(markdown), paragraphs, roles)).toEqual(paragraphs);
  });

  it('writes a lone tilde as it is, and escapes one beside struck text', () => {
    const paragraphs: WrittenParagraph[] = [
      { text: [{ text: 'path ~/garden, about ~5' }] },
      { text: [{ text: 'a~' }, { text: 'b', strike: true }] },
    ];
    const markdown = paragraphsMarkdown(paragraphs, roles);
    expect(markdown).toBe('path ~/garden, about ~5\n\na\\~~~b~~\n');
    expect(markdownParagraphs(readMarkdown(markdown), paragraphs, roles)).toEqual(paragraphs);
  });

  it('strikes no space inside a phrase that loses its ~~', () => {
    const paragraphs = [{ text: [{ text: 'old words here', strike: true as const }] }];
    const [after] = edited(paragraphs, (text) => text.replaceAll('~~', ''));
    expect(after?.text).toEqual([{ text: 'old words here' }]);
  });

  it("keeps the bold, italic and strike of a space at a mark's edge, which shows outside it", () => {
    const paragraphs = [
      { text: [{ text: 'bold ', bold: true as const }, { text: 'text' }] },
      { text: [{ text: 'leaning ', italic: true as const }, { text: 'end' }] },
      { text: [{ text: 'struck ', strike: true as const }, { text: 'out' }] },
    ];
    const after = edited(paragraphs, (text) =>
      text.replace('text', 'texts').replace('end', 'ends').replace('out', 'outs'),
    );
    expect(after.map(({ text }) => text)).toEqual([
      [{ text: 'bold ', bold: true }, { text: 'texts' }],
      [{ text: 'leaning ', italic: true }, { text: 'ends' }],
      [{ text: 'struck ', strike: true }, { text: 'outs' }],
    ]);
  });

  it("keeps an empty line in code's style where code is still beside it", () => {
    const CODE = 'Code Block';
    const empty = { style: CODE, text: [] };
    const broken = [
      line('npm i', CODE),
      line('```x', CODE),
      empty,
      line('## Heading', CODE),
      empty,
      empty,
      line('words', CODE),
      empty,
    ];
    const kept = edited(broken, (text) => text.replace('words', 'more'));
    // The last empty line is the fence's last line, and is read back from there.
    expect(kept.map(({ style }) => style)).toEqual(Array(8).fill(CODE));
    const mended = markdownParagraphs(
      readMarkdown('```\nnpm i\n```\n\n## Heading\n\nwords\n'),
      broken,
      roles,
    );
    // The empty lines inside code were shown, and are taken out with it.
    expect(mended).toEqual([
      line('npm i', CODE),
      { ...line('Heading', 'Heading 2'), level: 2 },
      line('words'),
    ]);
  });

  it('keeps notes in their turn, and changes a footnote', () => {
    const hidden = { text: 'a comment', note: 'annotation' as const };
    const foot = { text: 'old', note: 'footnote' as const };
    const paragraphs = [{ text: [{ text: 'one' }, hidden, { text: 'two' }, foot] }];
    const after = edited(paragraphs, (text) => text.replace('old', 'new'));
    expect(after[0]?.text.filter(({ note }) => note)).toEqual([hidden, { ...foot, text: 'new' }]);
  });

  it('shows the name of each picture at its place, and takes it back as the picture', () => {
    const shot = { text: 'colours', note: 'picture' as const };
    const linked = { text: 'art/tree.png', note: 'image' as const };
    const unnamed = { text: '', note: 'picture' as const };
    const hidden = { text: 'a comment', note: 'annotation' as const };
    const text = [{ text: 'one' }, hidden, shot, linked, unnamed];
    expect(paragraphsMarkdown([{ text }], roles)).toBe(
      'one![note](scrivener:note)![colours](scrivener:note)![art/tree.png](scrivener:note)![note](scrivener:note)\n',
    );
    expect(edited([{ text }], (markdown) => markdown.replace('one', 'two'))).toEqual([
      { text: [{ text: 'two' }, hidden, shot, linked, unnamed] },
    ]);
  });

  it('takes each picture by its name, whatever the order of the places', () => {
    const [one, two] = ['one', 'two'].map((text) => ({ text, note: 'picture' as const }));
    const hidden = { text: 'a comment', note: 'annotation' as const };
    const text = [one!, { text: ' and ' }, two!, hidden];
    const swapped = '![two](scrivener:note) and ![note](scrivener:note)![one](scrivener:note)';
    expect(edited([{ text }], () => swapped)).toEqual([
      { text: [two, { text: ' and ' }, hidden, one] },
    ]);
    expect(() => edited([{ text }], (markdown) => markdown.replace('![one]', '![three]'))).toThrow(
      'This paragraph holds no picture "three".',
    );
  });

  it('adds the file of a new picture as it is written, where its address has a percent sign of its own', () => {
    expect(withPicture('50%.png')).toEqual([
      { text: 'one ' },
      expect.objectContaining({ text: '50%.png' }),
    ]);
    expect(withPicture('50%25.png')).toEqual(withPicture('50%.png'));
  });

  it('keeps a picture with its paragraph where a new one comes before it', () => {
    const text = [{ text: 'shot', note: 'picture' as const }];
    expect(edited([{ text }], (markdown) => `new\n\n${markdown}`)).toEqual([
      { text: [{ text: 'new' }] },
      { text },
    ]);
  });

  it("adds a picture, and stops on a note's place that has no note to hold", () => {
    const [first] = markdownParagraphs(readMarkdown('one ![x](a.png)\n'), [], roles);
    expect(first?.text.at(-1)).toEqual({ text: 'a.png', note: 'picture' });
    expect(() =>
      markdownParagraphs(readMarkdown('one ![note](scrivener:note)\n'), [], roles),
    ).toThrow('Markdown can add only');
  });

  it('hands on a failure that is no refusal of the Markdown', () => {
    const broken = new Error('broken');
    const fits = {
      fitting: true,
      marked: new Set<string>(),
      tight: new Set<string>(),
      endsLists: false,
      picked: [],
      get original(): boolean {
        throw broken;
      },
    };
    expect(() =>
      markdownParagraphs(readMarkdown('* one\n'), [line('one')], { ...roles, bullet: 'B' }, fits),
    ).toThrow(broken);
  });

  it('adds and takes away paragraphs, and keeps a table cell where it is', () => {
    const cell = { table: 0, row: 0, column: 0, part: 0 };
    const paragraphs = [{ ...line('a'), cell }, line('b'), line('c')];
    const after = edited(paragraphs, (text) => `${text.replace('c\n', '')}new\n\nnewer\n`);
    expect(paragraphLines(after)).toEqual(['a', 'b', 'new', 'newer']);
    expect(after[0]?.cell).toEqual(cell);
    const [typed] = edited([{ ...line('apple'), cell }], (text) => text.replace('apple', 'pear'));
    expect(typed).toEqual({ ...line('pear'), cell });
  });

  it('adds a paragraph before one that stays, and takes one out', () => {
    expect(paragraphLines(edited([line('a'), line('b')], (text) => `new\n\n${text}`))).toEqual([
      'new',
      'a',
      'b',
    ]);
    const kept = [line('a'), line('gone'), line('c')];
    expect(paragraphLines(edited(kept, (text) => text.replace('gone\n\n', '')))).toEqual([
      'a',
      'c',
    ]);
  });

  it('takes the empty paragraph before a paragraph that went, else the one after it', () => {
    const spaced = [line('a'), { text: [] }, line('gone'), { text: [] }, line('c')];
    expect(paragraphLines(edited(spaced, (text) => text.replace('gone\n\n', '')))).toEqual([
      'a',
      '',
      'c',
    ]);
    const first = [line('gone'), { text: [] }, line('b')];
    expect(paragraphLines(edited(first, (text) => text.replace('gone\n\n', '')))).toEqual(['b']);
    const last = [line('a'), { text: [] }, line('gone')];
    expect(paragraphLines(edited(last, (text) => text.replace('\n\ngone', '')))).toEqual(['a']);
  });

  it('keeps the empty paragraph of one that went where a new one comes in its place', () => {
    const spaced = [line('a'), { text: [] }, line('gone'), { text: [] }, line('c')];
    expect(paragraphLines(edited(spaced, (text) => text.replace('gone', 'zebra')))).toEqual([
      'a',
      '',
      'zebra',
      '',
      'c',
    ]);
  });

  it('reads a line break, bold and a link, and keeps a list its style', () => {
    const list = { ordered: false, level: 0 };
    const [item] = edited([{ ...line('a', 'Aside'), list }], (text) => text.replace('a', 'b'));
    expect(item).toEqual({ ...line('b', 'Aside'), list });
    const [first] = markdownParagraphs(readMarkdown('**a**\\\n[b](https://a.b)\n'), [], roles);
    expect(first?.text).toEqual([
      { text: 'a', bold: true },
      { text: LINE_BREAK },
      { text: 'b', link: { kind: 'address', address: 'https://a.b' } },
    ]);
  });

  it('keeps code and italics, and passes over a comment that starts an item', () => {
    const paragraphs = [
      {
        text: [
          { text: 'a', style: 'Code Span' },
          { text: 'b', italic: true as const },
          { text: ' c' },
        ],
      },
    ];
    expect(edited(paragraphs, (text) => text.replace('c', 'd'))[0]?.text).toEqual([
      { text: 'a', style: 'Code Span' },
      { text: 'b', italic: true },
      { text: ' d' },
    ]);
    expect(
      paragraphLines(markdownParagraphs(readMarkdown('<!-- item A -->\n\none\n'), [], roles)),
    ).toEqual(['one']);
  });

  it('makes a footnote of one that is new', () => {
    const [first] = markdownParagraphs(readMarkdown('one[^1]\n\n[^1]: said\n'), [], roles);
    expect(first?.text.at(-1)).toEqual({ text: 'said', note: 'footnote' });
  });

  it('keeps an empty line in code where it was, adding no paragraph', () => {
    const code = [line('a', 'Code Block'), line('', 'Code Block'), line('b', 'Code Block')];
    code[1]!.text = [];
    const markdown = paragraphsMarkdown(code, roles);
    expect(markdown).toBe('```\na\n\nb\n```\n');
    expect(markdownParagraphs(readMarkdown(markdown), code, roles)).toEqual(code);
  });

  describe('an empty list item', () => {
    const list = { ordered: false, level: 0 };
    const item: WrittenParagraph = { text: [], list };

    it('shows as its mark, and stays the same paragraph', () => {
      const paragraphs = [line('a'), { ...line('b'), list }, item, line('c')];
      expect(paragraphsMarkdown(paragraphs, roles)).toBe('a\n\n* b\n*\n\nc\n');
      const after = edited(paragraphs, (text) => text.replace('c', 'd'));
      expect(after).toEqual([...paragraphs.slice(0, 3), line('d')]);
      expect(after[2]).toBe(item);
    });

    it('takes the words that the person types in it, in its style', () => {
      const styled = { ...item, style: 'Aside' };
      expect(edited([line('a'), styled], (text) => text.replace('*', '* b'))).toEqual([
        line('a'),
        { ...line('b', 'Aside'), list },
      ]);
    });

    it('goes alone, and leaves the empty paragraph beside it', () => {
      const paragraphs = [line('a'), { text: [] }, item, { text: [] }, line('c')];
      expect(edited(paragraphs, (text) => text.replace('*\n\n', ''))).toEqual([
        line('a'),
        { text: [] },
        { text: [] },
        line('c'),
      ]);
    });
  });

  it('keeps each paragraph whose block says what it said as the same paragraph', () => {
    const paragraphs = [line('one'), line('two')];
    const typed = paragraphsMarkdown(paragraphs, roles).replace('two', 'three');
    const [kept, changed] = markdownParagraphs(readMarkdown(typed), paragraphs, roles);
    expect(kept).toBe(paragraphs[0]);
    expect(changed).toEqual(line('three'));
    const quoting = { ...roles, quote: 'Said' };
    expect(paragraphsMarkdown(paragraphs, quoting)).toBe(paragraphsMarkdown(paragraphs, roles));
  });

  it('says which paragraphs Markdown shows: all but an empty one outside a table, a list and code', () => {
    const empty = (style?: string): WrittenParagraph => ({ ...line('', style), text: [] });
    const known = { ...roles, languages: { 'Code Block sh': true } };
    const paragraphs = [
      empty('Code Block'),
      line('a'),
      empty(),
      line('b', 'Code Block sh'),
      empty(),
      empty('Code Block sh'),
      line('c', 'Code Block sh'),
      empty('Code Block'),
      empty('Heading 1'),
      { text: [], cell: { table: 0, row: 0, column: 0, part: 0 } },
      { text: [], list: { ordered: true, level: 0 } },
    ];
    expect(shownPlaces(paragraphs, known)).toEqual([1, 3, 5, 6, 7, 9, 10]);
  });
});
