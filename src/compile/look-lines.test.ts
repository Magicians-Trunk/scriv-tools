/** Bold and italics on lines where a reader shows code, HTML or a mark, and where looks meet. */
import { describe, expect, it } from 'vite-plus/test';
import { compileProject } from '../../test/compile-project.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { field, fixtureProject, STYLES } from '../../test/fixture.ts';
import { bare } from '../../test/round-trip.ts';
import { BULLET, LIST, listItem, PARA } from '../../test/rtf-builder.ts';
import { inParagraphStyle, inStyle } from '../../test/setting-trial.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';
import type { FormatStyleModel } from './scrformat-layouts.ts';

const BOLD = field(String.raw`{\b x}`);
const ITALICS = field(String.raw`{\i x}`);
const BOTH = field(String.raw`{\b\i x}`);
const LOUD = { type: 'Char', prefix: '[', suffix: ']', format: BOLD } as const;
const UNPLACED = ['styles/look-unplaced'];

function converting({ projectSettings: { options } }: CompileXml) {
  options.convertRichTextToMmd = { convert: true, doNotEscape: true };
}

type Styles = Record<string, Partial<FormatStyleModel>>;

/** Bare sections, in a format with these styles in place of its own of their names. */
const styled = (styles: Styles) => (format: Scrformat) => {
  bare(format);
  format.styles = [
    ...format.styles!.filter(({ name }) => !(name in styles)),
    ...Object.entries(styles).map(([name, style]) => ({
      name,
      id: `F-${name}`,
      type: 'Para+Char' as const,
      ...style,
    })),
  ];
};

/** The compile of one item's text, with the settings that it warns of. */
async function compiled(styles: Styles, item: Partial<ItemSpec>) {
  const ids: string[] = [];
  const project = await fixtureProject({
    items: [{ id: 'A', title: 'Alpha', ...item }],
    styles: [
      { name: 'Loud', id: 'S-LOUD', type: 'Char' },
      { name: 'Calm', id: 'S-CALM', type: 'Char' },
    ],
    format: styled(styles),
    compile: converting,
  });
  const text = await compileProject(project, {
    onWarning: ({ setting }) => void ids.push(setting!.id),
  });
  // An empty line splits each fence that a test types over paragraphs, which is no part of its look.
  const warnings = ids.filter((id) => id !== 'text-to-markdown/split-markup');
  return { text: text.replace('# Alpha\n\n', ''), warnings };
}

const loud = (text: string) => ({ text, styles: ['S-LOUD', 'S-CALM'] });
const marked = (text: string) => ({
  text: `${inParagraphStyle(text)}${PARA}so`,
  styles: [STYLES.marked, 'S-LOUD', 'S-CALM'],
});

describe('a look where a reader shows code or HTML', () => {
  it.each([
    ['a typed fence', LOUD, `\`\`\`${PARA}${inStyle('x')}${PARA}\`\`\``, '```\n\n[x]\n\n```'],
    [
      'a typed fence, with no prefix or suffix, in the middle of a line',
      { type: 'Char', format: BOLD },
      `\`\`\`${PARA}a ${inStyle('x')} b${PARA}\`\`\``,
      '```\n\na x b\n\n```',
    ],
    [
      'code that runs over two lines',
      { type: 'Char', prefix: '`a\n', suffix: '\nb`', format: BOLD },
      `so ${inStyle('x')}`,
      'so `a\nx\nb`',
    ],
  ] as const)('writes no marks in %s, and warns', async (_what, style, text, written) => {
    expect(await compiled({ Loud: style }, loud(text))).toEqual({
      text: written,
      warnings: UNPLACED,
    });
  });

  it.each([
    ['HTML', '<div>\n', '\n</div>', '<div>\none\n</div>\n\nso'],
    ['a fence and a comment mark', '```js\n// ', '\n```', '```js\n// one\n```\n\nso'],
  ])('writes no marks after a prefix of %s', async (_what, prefix, suffix, written) => {
    const style = { prefix, suffix, format: BOLD };
    expect(await compiled({ Marked: style }, marked('one'))).toEqual({
      text: written,
      warnings: UNPLACED,
    });
  });

  it('writes them beside code that starts and ends on its line', async () => {
    const { text, warnings } = await compiled({ Loud: LOUD }, loud(`so \`a\` ${inStyle('x')}`));
    expect(text).toBe('so `a` **[x]**');
    expect(warnings).toEqual([]);
  });

  it('writes none where a line opens code after an escaped backtick', async () => {
    const style = { type: 'Char', prefix: '\nx ', suffix: ' y`', format: BOLD } as const;
    const { text } = await compiled({ Loud: style }, loud(`so \\\\\`a\` b${inStyle('c')}`));
    expect(text).toBe('so \\`a` b\nx c y`');
  });

  it('writes them after HTML that an empty line ends', async () => {
    const style = { prefix: '<div>\n\n', suffix: '\n\n</div>', format: BOLD };
    const { text } = await compiled({ Marked: style }, marked('one'));
    expect(text).toBe('<div>\n\n**one**\n\n</div>\n\nso');
  });
});

describe('a line that holds only a prefix or a suffix', () => {
  it.each([
    ['the line under a heading', '', '\n===', '**one**\n===\n\nso'],
    ['the first line of an alert', '> [!NOTE]\n> ', '', '> [!NOTE]\n> **one**\n\nso'],
    ['a container', '::: note\n', '\n:::', '::: note\n**one**\n:::\n\nso'],
    ['math', '$$\n', '\n$$', '$$\n**one**\n$$\n\nso'],
    ['LaTeX', '\\begin{note}\n', '\n\\end{note}', '\\begin{note}\n**one**\n\\end{note}\n\nso'],
  ])('has no marks: %s', async (_what, prefix, suffix, written) => {
    const style = { prefix, suffix, format: BOLD };
    expect(await compiled({ Marked: style }, marked('one'))).toEqual({
      text: written,
      warnings: UNPLACED,
    });
  });
});

describe('a line with nothing that takes marks', () => {
  it.each([
    ['a dash of a list with no text', {}, inStyle('-'), '-', UNPLACED],
    [
      'the start of a row of a table',
      { prefix: 'a | b\n---|---\n' },
      inStyle('c | d'),
      'a | b\n---|---\nc | d',
      UNPLACED,
    ],
    ['the hashes of a heading with text', {}, `${inStyle('#')} Title`, '# Title', []],
    ['spaces between words', {}, String.raw`a{\b  }b`, 'a b', []],
  ])('has no marks: %s', async (_what, style, text, written, warnings) => {
    const Loud = { type: 'Char', format: BOLD, ...style } as const;
    expect(await compiled({ Loud }, loud(text))).toEqual({ text: written, warnings });
  });

  it('has no marks where it holds only spaces, between lines of a prefix', async () => {
    const style = { prefix: 'a\n \n', format: BOLD };
    const { text } = await compiled({ Marked: style }, marked('one'));
    expect(text).toBe('a\n \n**one**\n\nso');
  });
});

it.each([
  ['the hashes of a heading with no text', '##'],
  ['a rule', '---'],
])('writes no marks around %s, and warns', async (_what, line) => {
  const { text, warnings } = await compiled(
    { Loud: { type: 'Char', format: BOLD } },
    loud(inStyle(line)),
  );
  expect(text).toBe(line);
  expect(warnings).toEqual(UNPLACED);
});

describe('looks that touch', () => {
  const AROUND = { prefix: '(', suffix: ')', format: BOLD };
  const CALM = { type: 'Char', prefix: '{', suffix: '}', format: BOLD } as const;
  it.each([
    [
      'a character style in a paragraph style',
      { Marked: AROUND, Loud: LOUD },
      inStyle('c', 1),
      '**([c])**',
    ],
    [
      'a style in italics in a paragraph style in bold',
      { Marked: AROUND, Loud: { ...LOUD, format: ITALICS } },
      `p ${inStyle('c', 1)}`,
      '**(p** ***[c]*)**',
    ],
    [
      'a quote in bold around a style in both',
      { Marked: { prefix: '> ', format: BOLD }, Loud: { ...LOUD, format: BOTH } },
      inStyle('c', 1),
      '> ***[c]***',
    ],
    [
      'two character styles',
      { Loud: LOUD, Calm: CALM },
      `a ${inStyle('x', 1)}${inStyle('y', 2)} b`,
      'a **[x]{y}** b',
    ],
  ])('are in one pair of marks: %s', async (_what, styles, text, written) => {
    const result = await compiled({ Marked: { prefix: '', suffix: '' }, ...styles }, marked(text));
    expect(result).toEqual({ text: `${written}\n\nso`, warnings: [] });
  });

  it.each([
    ['all of it', String.raw`{\i y}`, 'a **[*y*]** b'],
    ['its start', String.raw`{\i y} z`, 'a **[*y*** **z]** b'],
    ['its end', String.raw`x {\i y}`, 'a **[x** ***y*]** b'],
  ])('keep the italics of the text in a bold style, for %s', async (_what, text, written) => {
    const result = await compiled({ Loud: LOUD }, loud(`a ${inStyle(text)} b`));
    expect(result).toEqual({ text: written, warnings: [] });
  });
});

describe('a prefix and a suffix that write the look themselves', () => {
  it.each([
    ['**', BOLD, '**loud**'],
    ['__', BOLD, '__loud__'],
    ['*', ITALICS, '*loud*'],
    ['_', ITALICS, '_loud_'],
    ['***', BOLD, '***loud***'],
    ['**', BOTH, '***loud***'],
    ['_', BOLD, '**_loud_**'],
  ])('%s get only the marks that they lack', async (ends, format, written) => {
    const style = { type: 'Char', prefix: ends, suffix: ends, format } as const;
    const result = await compiled({ Loud: style }, loud(`a ${inStyle('loud')} b`));
    expect(result).toEqual({ text: `a ${written} b`, warnings: [] });
  });
});

it('writes marks after a list marker that a prefix writes in a list', async () => {
  const style = { type: 'Char', prefix: '1. ', suffix: '', format: BOLD } as const;
  const item = loud(`${LIST}${listItem(1, 0, BULLET, inStyle('1'))}`);
  const { text } = await compiled({ Loud: style }, item);
  expect(text).toBe('* 1. **1**\n');
});
