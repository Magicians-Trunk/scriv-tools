import { describe, expect, it } from 'vite-plus/test';
import { readFormatDesign } from './format-design.ts';
import type { StyleType } from '../project/project-styles.ts';
import type { FormatDesign, StyleDesign } from './format-design.ts';
import { styleClashes, styleClosing, styleFunctionsOf, styleOpening } from './style-clashes.ts';
import { formatOf, opened } from '../../test/format-design-project.ts';

/** The fixture's format: Block Quote is its block quote, Code Block its code block, Code Span its code span. */
const fixture = async (): Promise<FormatDesign> =>
  readFormatDesign(await formatOf((await opened()).project));

/** A style of the fixture's format, by name. */
const styleOf = (design: FormatDesign, name: string) =>
  design.styles.find((style) => style.name === name)!;

/** A new style of the given type, with the parts given. */
const style = (name: string, type: StyleType, parts: Partial<StyleDesign> = {}): StyleDesign => ({
  id: `S-${name}`,
  name,
  type,
  prefix: '',
  suffix: '',
  paraPrefix: '',
  deleteText: false,
  rawMarkup: false,
  ...parts,
});

/** The fixture's format, with these styles added. */
async function withStyles(...added: StyleDesign[]): Promise<FormatDesign> {
  const design = await fixture();
  return { ...design, styles: [...design.styles, ...added] };
}

describe('styleOpening', async () => {
  const design = await fixture();
  const functions = {
    blockQuoteStyle: 'Block Quote',
    codeBlockStyle: 'Code Block',
    codeSpanStyle: 'Code Span',
  };

  it("writes a paragraph style's line marker, prefix and line prefix, in that order", () => {
    const quote = { ...styleOf(design, 'Block Quote'), prefix: '**', paraPrefix: '| ' };
    expect(styleOpening(quote, functions)).toBe('> **| ');
    expect(styleOpening(styleOf(design, 'Code Block'), functions)).toBe('\t```');
  });

  it("writes a character style's prefix after a code span's backtick, and no line prefix", () => {
    const span = { ...styleOf(design, 'Code Span'), prefix: '<', paraPrefix: '| ' };
    expect(styleOpening(span, functions)).toBe('`<');
    expect(styleOpening(style('Key', 'Char', { prefix: '<kbd>' }), functions)).toBe('<kbd>');
  });

  it('writes nothing for a style whose text the compile leaves out', () => {
    expect(
      styleOpening(style('Hidden', 'Para', { prefix: '# ', deleteText: true }), functions),
    ).toBe('');
  });
});

describe('styleClosing', () => {
  const functions = { codeSpanStyle: 'Code Span' };

  it("writes a style's suffix, before a code span's backtick", () => {
    expect(styleClosing(style('Key', 'Char', { suffix: '</kbd>' }), functions)).toBe('</kbd>');
    expect(styleClosing(style('Code Span', 'Char', { suffix: '>' }), functions)).toBe('>`');
    expect(styleClosing(style('Tip', 'Para', { suffix: '\n:::' }), functions)).toBe('\n:::');
  });

  it('writes no backtick for a paragraph style that the format uses for code spans', () => {
    const span = style('Code Span', 'Para', { suffix: '>', paraSuffix: ';' });
    expect(styleOpening(span, functions)).toBe('');
    expect(styleClosing(span, functions)).toBe(';>');
  });

  it('writes nothing for a style whose text the compile leaves out', () => {
    expect(
      styleClosing(style('Hidden', 'Char', { suffix: '!', deleteText: true }), functions),
    ).toBe('');
  });
});

describe('styleFunctionsOf', () => {
  it('has a code blocks style, unless its fence is on a line of its own', async () => {
    const design = await fixture();
    const nameWith = (prefix: string) => {
      styleOf(design, 'Code Block').prefix = prefix;
      return styleFunctionsOf(design).codeBlockStyle;
    };
    expect(nameWith('')).toBe('Code Block');
    expect(nameWith('```')).toBe('Code Block');
    expect(nameWith('```\n')).toBeUndefined();
  });
});

describe('styleClashes', () => {
  it('finds a clash in a format with no code blocks style', async () => {
    const design = { ...(await fixture()), codeBlockStyle: '' };
    const added = {
      ...design,
      styles: [...design.styles, style('Source', 'Para', { prefix: '```' })],
    };
    expect(styleClashes(added)).toEqual([{ opening: '```', styles: ['Code Block', 'Source'] }]);
  });

  it('gives a code blocks style that opens a code fence no tab, as the compile turns the setting off', async () => {
    const design = await fixture();
    styleOf(design, 'Code Block').prefix = '```\n';
    const fenced = {
      ...design,
      styles: [...design.styles, style('Source', 'Para', { prefix: '```\n' })],
    };
    expect(styleClashes(fenced)).toEqual([{ opening: '```\n', styles: ['Code Block', 'Source'] }]);
  });

  it('gives a code blocks style with no fence its tab', async () => {
    const design = await fixture();
    Object.assign(styleOf(design, 'Code Block'), { prefix: '', suffix: '' });
    const indented = {
      ...design,
      styles: [...design.styles, style('Indented', 'Para', { paraPrefix: '\t' })],
    };
    expect(styleClashes(indented)).toEqual([{ opening: '\t', styles: ['Code Block', 'Indented'] }]);
  });

  it('finds none in a format whose styles each start their output in their own way', async () => {
    expect(styleClashes(await fixture())).toEqual([]);
  });

  it('names the styles whose output starts with the same text, in the order of the format', async () => {
    const design = await withStyles(
      style('Aside', 'Para', { paraPrefix: '| ' }),
      style('Title', 'Para', { prefix: '# ' }),
      style('Strong', 'Char', { prefix: '**', suffix: '**' }),
      style('Loud', 'Char', { prefix: '**', suffix: '!' }),
    );
    expect(styleClashes(design)).toEqual([
      { opening: '# ', styles: ['Heading 1', 'Title'] },
      { opening: '| ', styles: ['Marked', 'Aside'] },
      { opening: '**', styles: ['Strong', 'Loud'] },
    ]);
  });

  it('finds no clash where one opening only starts another, nor among styles that write none', async () => {
    const design = await withStyles(
      style('Note', 'Para', { prefix: '> **Note:** ' }),
      style('Plain', 'Para'),
      style('Gone', 'Para', { paraPrefix: '| ', deleteText: true }),
    );
    expect(styleClashes(design)).toEqual([]);
  });

  it('counts the line marker of a block quote in its opening', async () => {
    const design = await withStyles(style('Quoted', 'Para', { prefix: '> ' }));
    expect(styleClashes(design)).toEqual([{ opening: '> ', styles: ['Block Quote', 'Quoted'] }]);
  });

  it('gives no style a line marker when the format names no style for it', async () => {
    const design = {
      ...(await withStyles(style('Quoted', 'Para', { prefix: '> ' }))),
      blockQuoteStyle: '',
    };
    expect(styleClashes(design)).toEqual([]);
  });
});
