import { describe, expect, it } from 'vite-plus/test';
import type { Block } from '../markdown/markdown-tree.ts';
import { compiledBlocks, styledBlocks } from './styles-back.ts';
import type { StylesBack } from './styles-back.ts';

/** A tip, a note with a line prefix, a quote, a fence, and a key in a character style. */
const STYLES: StylesBack = {
  openings: [
    { text: '!!! note\n    ', closing: '', line: '    ', lineEnd: '', style: 'Note' },
    { text: ':::tip\n', closing: '\n:::', line: '', lineEnd: '', style: 'Tip' },
    { text: '~~~\n', closing: '\n~~~', line: '', lineEnd: '', style: 'Source' },
    { text: '> ', closing: '', line: '> ', lineEnd: '', style: 'Quote' },
    { text: '\t', closing: '', line: '\t', lineEnd: '', style: 'Indented' },
    { text: '```', closing: '```', line: '', lineEnd: '', style: 'Bare' },
    { text: '| ', closing: '', line: '| ', lineEnd: '', style: 'Piped' },
  ],
  characters: [{ text: '<<', closing: '>>', line: '', lineEnd: '', style: 'Key' }],
  alike: [
    { text: ':::box\n', closing: '\n:::', line: '', lineEnd: '', style: 'Aside' },
    { text: ':::box\n', closing: '\n:::', line: '', lineEnd: '', style: 'Box' },
    { text: ':::box\n', closing: '', line: '', lineEnd: '', style: 'Panel' },
  ],
  separators: [],
  marked: new Set(),
  quote: 'Quote',
  code: 'Indented',
  caption: 'Caption',
};

/** The same styles, where the code blocks setting puts its tab before a bare fence. */
const TABBED: StylesBack = {
  ...STYLES,
  openings: [{ text: '\t```', closing: '```', line: '\t', lineEnd: '', style: 'Indented' }],
};

/** Each text block's style and its atoms' text, each with its character style. */
const read = (text: string) =>
  styledBlocks(text, STYLES).blocks.map((block: Block) =>
    block.kind === 'text'
      ? [
          block.alike ?? block.style,
          block.atoms.map(({ value, style }) => (style ? `${style}:${value}` : value)),
        ]
      : block,
  );

/** A style that writes text at each end of its lines, and none around its run. */
const ENDED: StylesBack = {
  ...STYLES,
  openings: [{ text: '| ', closing: '!', line: '| ', lineEnd: '!', style: 'Ended' }],
};

/** Each text block's style, by the style that writes text at each end of its lines. */
const endedIn = (text: string) =>
  styledBlocks(text, ENDED).blocks.map((block) => block.kind === 'text' && block.style);

/** Styles that write text before their own on its line, or on the line before it. */
const BEGINNING: StylesBack = {
  ...STYLES,
  openings: ['# ', '> **Note:** ', '* (a) ', 'Note:\n'].map((text) => ({
    text,
    closing: '',
    line: '',
    lineEnd: '',
    style: text,
  })),
};

/** The kind of each text block, by some styles, where the text goes on in a line or starts one. */
const shapesOf = (text: string, styles: StylesBack, begun?: boolean) =>
  styledBlocks(text, styles, undefined, begun).blocks.map(
    (block) => block.kind === 'text' && block.shape.kind,
  );

describe('styledBlocks', () => {
  it('takes the text at both ends of each line off, where the last line has it too', () => {
    expect(endedIn('| one!\n| two!\n\n| three')).toEqual(['Ended', undefined]);
  });

  it('gives a run of paragraphs the style whose text stands around it, without that text', () => {
    expect(read('Plain\n\n:::tip\nOne\n\nTwo\n:::\n\nAfter')).toEqual([
      [undefined, ['Plain']],
      ['Tip', ['One']],
      ['Tip', ['Two']],
      [undefined, ['After']],
    ]);
  });

  it('reads no block in the words after text that a style writes on their line', () => {
    expect(shapesOf('# 1. one', BEGINNING)).toEqual(['paragraph']);
    expect(shapesOf('> **Note:** 1. one', BEGINNING)).toEqual(['paragraph']);
    expect(shapesOf('* (a) 1. one', BEGINNING)).toEqual(['paragraph']);
    expect(shapesOf('Note:\n1. one', BEGINNING)).toEqual(['list']);
  });

  it('reads no block at the start of text that goes on in a line', () => {
    expect(shapesOf('1. one\n\n1. two', STYLES, true)).toEqual(['paragraph', 'list']);
    expect(shapesOf('1. one\n\n1. two', STYLES)).toEqual(['list', 'list']);
  });

  it('reads a caption in brackets as words', () => {
    expect(read('| a |\n| --- |\n[~~~ b c]').at(-1)).toEqual(['Caption', ['~~~ b c']]);
  });

  it("takes a style's line text off each line, and ends a run with no closing at its paragraph", () => {
    expect(read('!!! note\n    one\n    two\n\nAfter')).toEqual([
      ['Note', ['one\ntwo']],
      [undefined, ['After']],
    ]);
  });

  it('ends a run at the first line that ends with the closing, and none where no line does', () => {
    expect(read(':::tip\na\n:::b\n:::')).toEqual([['Tip', ['a\n:::b']]]);
    expect(read(':::tip\nNo end')).toEqual([[undefined, [':::tip\nNo end']]]);
  });

  it('finds a run only where a block starts', () => {
    expect(read('Text\n:::tip\nX\n:::')).toEqual([[undefined, ['Text\n:::tip\nX\n:::']]]);
  });

  it('leaves the text of a fence or a style Markdown means for Markdown to read, in the style', () => {
    expect(read('~~~\nlet a;\n~~~\n\n> quoted')).toEqual([
      ['Source', ['let a;']],
      ['Quote', ['quoted']],
    ]);
  });

  it('gives a run of text the character style whose text stands around it, past escapes', () => {
    expect(read('Press \\*<<Ctrl>> or <<Alt')).toEqual([
      [undefined, ['Press *', 'Key:Ctrl', ' or <<Alt']],
    ]);
    expect(read('> In <<Tab>>')).toEqual([['Quote', ['In ', 'Key:Tab']]]);
    expect(read('\t<<x>>')).toEqual([['Indented', ['<<x>>']]]);
  });

  it('keeps a character that a reader sees as one in one piece', () => {
    expect(read('<<\u{1F44D}\u{1F3FD}>> ok')).toEqual([
      [undefined, ['Key:\u{1F44D}\u{1F3FD}', ' ok']],
    ]);
  });

  it('gives a whole text node the style of the run it starts in where a reference changes it', () => {
    expect(read('A &amp; <<B>>')).toEqual([[undefined, ['A & B']]]);
    expect(read('<<A &amp; B>>')).toEqual([[undefined, ['Key:A & B']]]);
  });

  it('gives a run that several styles open and end alike those styles, and no style', () => {
    expect(read(':::box\nOne\n:::\n\nAfter')).toEqual([
      [['Aside', 'Box'], ['One']],
      [undefined, ['After']],
    ]);
  });

  it('leaves a block that is no text as it reads, in a run in a style', () => {
    expect(read(':::tip\n<!-- item A -->\n\nOne\n:::')).toEqual([
      { kind: 'item', item: 'A' },
      ['Tip', ['One']],
    ]);
  });

  it('gives a run that only one of the styles that open alike ends that style', () => {
    expect(read(':::box\nOne')).toEqual([['Panel', ['One']]]);
  });

  it('reads code that Markdown does not read as code by its style, a line of code to a line', () => {
    expect(read('```a*b\n\nc_[d]```\n\nAfter')).toEqual([
      ['Bare', ['a*b']],
      ['Bare', ['']],
      ['Bare', ['c_[d]']],
      [undefined, ['After']],
    ]);
    const tabbed = styledBlocks('\t```one\n\ttwo```', TABBED).blocks;
    expect(tabbed.map((block) => block.kind === 'text' && block.atoms[0]!.value)).toEqual([
      'one',
      'two',
    ]);
  });

  it("reads a table's rows as no run, and the line in brackets under them as its caption", () => {
    expect(read('| a | b |\n| :-- | :-- |\n| c | d |\n[Two letters]\n\nAfter')).toEqual([
      [undefined, ['a']],
      [undefined, ['b']],
      [undefined, ['c']],
      [undefined, ['d']],
      ['Caption', ['Two letters']],
      [undefined, ['After']],
    ]);
    expect(read('| a | b |\n| :-- | :-- |')).toEqual([
      [undefined, ['a']],
      [undefined, ['b']],
    ]);
    expect(read('| not a table')).toEqual([['Piped', ['not a table']]]);
    const uncaptioned = styledBlocks('| a |\n| :-- |\n[Note]', { ...STYLES, caption: undefined });
    expect(uncaptioned.blocks.at(-1)).toMatchObject({ atoms: [{ value: '[Note]' }] });
  });

  it('says what stops the read of the Markdown', () => {
    expect(styledBlocks('<div>x</div>', STYLES).problems).toHaveLength(1);
  });
});

describe('compiledBlocks', () => {
  it('reads code that Markdown does not read as code as one block, each block at its place', () => {
    const text = '# Title\n\n```one\n\ntwo```\n\nAfter *this*';
    const blocks = compiledBlocks(text, STYLES);
    expect(blocks.map(({ type }) => type)).toEqual(['heading', 'code', 'paragraph']);
    expect(
      blocks.map(({ position }) => text.slice(position!.start.offset, position!.end.offset)),
    ).toEqual(['# Title', '```one\n\ntwo```', 'After *this*']);
    const [, , after] = blocks;
    expect(after!.position!.start).toEqual({ line: 7, column: 1, offset: 25 });
    expect(after).toMatchObject({
      children: [{}, { position: { start: { line: 7, column: 7 } } }],
    });
  });
});
