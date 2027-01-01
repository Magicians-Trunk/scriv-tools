import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import {
  compiled,
  converting,
  fromFolder,
  ingested,
  inOwnStyle,
  modelOf,
} from '../../test/ingested-folder.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { struck } from '../../test/rtf-builder.ts';
import { compileModel } from '../compile/compile.ts';
import { compiledPieces } from '../compile/item-compile.ts';
import type { OutputNode } from '../compile/output.ts';
import { readModel } from '../project/model.ts';
import { wholeLooks } from './whole-looks.ts';
import type { Looks } from './whole-looks.ts';

/** The marks of each look. */
const MARKS = { bold: '**', italic: '*', strike: '~~' } as const;

const text = (value: string): OutputNode => ({ kind: 'text', text: value });

/** A code span. */
const code = (value: string): OutputNode => ({
  kind: 'run',
  open: '`',
  close: '`',
  spaceAfter: true,
  children: [text(value)],
});

/** A run that writes the marks of some looks, the outer ones first. */
function marked(looks: Looks, ...children: OutputNode[]) {
  const open = [...looks].map((look) => MARKS[look]).join('');
  const close = [...looks]
    .map((look) => MARKS[look])
    .toReversed()
    .join('');
  return { kind: 'run' as const, open, close, children };
}

/** Some output as the compile writes it. */
const written = (nodes: readonly OutputNode[]): string =>
  nodes
    .map((node) =>
      node.kind === 'run'
        ? node.open + written(node.children) + node.close
        : 'text' in node
          ? node.text
          : '',
    )
    .join('');

/** Some output with the marks of each look around the whole of its text, where the texts have these looks. */
const whole = (nodes: readonly OutputNode[], looks: ReadonlyMap<OutputNode, Looks>) =>
  written(wholeLooks(nodes, { looks, runOf: (each) => marked(each) }));

/** Text in a character style, as Scrivener saves it, by the style's place in its list. */
const inStyle = (at: number, value: string) => `<$Scr_Cs::${at}>${value}<!$Scr_Cs::${at}>`;

const BOLD: Looks = new Set(['bold']);

describe('the marks of a look around the whole of its text', () => {
  it('go around a link to a document, and the code in it', () => {
    const inCode = code('x');
    const own = inCode.kind === 'run' ? inCode.children[0]! : inCode;
    const bold = marked(BOLD, text('see'));
    const space = text(' ');
    const nodes: OutputNode[] = [
      bold,
      space,
      { kind: 'edge', text: '[', link: 'B', edge: 'open' },
      inCode,
      { kind: 'edge', text: '](#b)', link: 'B', edge: 'close' },
    ];
    const looks = new Map([bold, space, own].map((node) => [node, BOLD] as const));
    expect(whole(nodes, looks)).toBe('**see [`x`](#b)**');
  });

  it('leave out a style that writes none, and code with no look', () => {
    const key = { kind: 'run' as const, open: '<kbd>', close: '</kbd>', children: [text('K')] };
    const bold = marked(BOLD, text('a'));
    expect(whole([bold, key, code('x')], new Map([[bold, BOLD]]))).toBe('**a**<kbd>K</kbd>`x`');
  });

  it('go on past the place where a line starts', () => {
    const inCode = text('x');
    const span = { ...marked(new Set()), open: '`', close: '`', spaceAfter: true as const };
    const bold = marked(BOLD, text('a '));
    const nodes: OutputNode[] = [
      bold,
      { kind: 'line-start', text: '' },
      { ...span, children: [inCode] },
      { kind: 'line-start', text: '' },
    ];
    const looks = new Map<OutputNode, Looks>([
      [bold, BOLD],
      [inCode, BOLD],
    ]);
    expect(whole(nodes, looks)).toBe('**a `x`**');
  });

  it('keep the marks of the other look around a link', () => {
    const [italic, both]: Looks[] = [new Set(['italic']), new Set(['bold', 'italic'])];
    const link = [
      text('d '),
      { kind: 'edge' as const, text: '[', link: 'B', edge: 'open' as const },
      text('b'),
      { kind: 'edge' as const, text: '](#b)', link: 'B', edge: 'close' as const },
    ];
    const first = marked(both!, ...link);
    const space = text(' ');
    const second = marked(italic!, text('c'));
    const looks = new Map<OutputNode, Looks>([
      [first, both!],
      [space, italic!],
      [second, italic!],
    ]);
    expect(whole([first, space, second], looks)).toBe('***d [b](#b)** c*');
  });
});

describe('a compile whose marks go around code', () => {
  it.each([
    ['before it', 'は[**こ**](https://a.b) と'],
    ['after it', 'x [**y**](https://a.b)です'],
    ['on no side', 'x **[y](https://a.b)**。'],
    ['after it and bold text before it', '**y**[**z**](https://a.b)です'],
    ['before it and bold text after it', 'は[**y**](https://a.b)**z** x'],
    ['after two links', '**[y](https://a.b)**[**z**](https://a.c)です'],
    ['on each side of two links', 'は[**y**](https://a.b)[**z**](https://a.c)です'],
  ])(
    'has the marks of a whole link where Markdown reads them, with a letter %s',
    async (_, line) => {
      const files = { 'a.md': `${line}\n\nUse **the \`x\` flag** and **[a](https://a.b)** now.\n` };
      const project = await inOwnStyle(files);
      await ingested(project);
      expect(await compiled(project)).toEqual(files);
      expect((await again(project)).leftOut).toEqual([]);
    },
  );

  it('has the marks around a link beside a footnote', async () => {
    const project = await inOwnStyle({
      'a.md': 'Use **the `x` flag** and x[^1]**[a](https://a.b)** now.\n\n[^1]: n\n',
    });
    await ingested(project);
    expect((await compiled(project))['a.md']).toContain(']**[a](https://a.b)** now.');
  });

  it('holds a new item under one whose link has its marks inside', async () => {
    const items = '- x [*a*](https://a.b)\n- y [**b**](https://a.b)\n';
    const flag = '\nUse **the `x` flag** and **[a](https://a.b)** now.\n';
    const project = await inOwnStyle({ 'a.md': `${items}${flag}` });
    await ingested(project);
    const { leftOut } = await again(project, { 'a.md': `${items}- z\n${flag}` });
    expect(leftOut).toEqual([]);
    expect((await compiled(project))['a.md']).toContain('\n- z\n');
  });

  it('writes one pair of tildes where a style writes them', async () => {
    const project = await fixtureProject({
      items: [
        {
          id: 'A',
          title: 'First',
          styles: ['S-STRUCK', 'S-CODESPAN'],
          text: `${inStyle(0, 'the')}${struck(' ')}${inStyle(1, struck('x'))}`,
        },
      ],
      styles: [{ name: 'Struck', id: 'S-STRUCK', type: 'Char' }],
      format: ({ styles }) =>
        void styles!.push({
          name: 'Struck',
          id: 'F-STRUCK',
          type: 'Char',
          prefix: '~~',
          suffix: '~~',
        }),
    });
    const model = await readModel(project);
    const format = { ...model.format, markdown: { looksAroundCode: true } };
    expect(await compileModel({ ...model, format }, {})).toContain('~~the `x`~~');
  });

  it('writes no marks where the format has no style for the look', async () => {
    const words = `{\\b the }${inStyle(0, '{\\b x}')}`;
    const project = await fixtureProject({
      items: [{ id: 'A', title: 'First', styles: ['S-CODESPAN'], text: words }],
    });
    const model = await readModel(project);
    const format = { ...model.format, markdown: { looksAroundCode: true } };
    expect(await compileModel({ ...model, format }, {})).toContain('the `x`');
  });

  it('names the setting that wrote the marks, where the compile converts rich text', async () => {
    const files = { 'a.md': '# T\n\nUse **the `x` flag** now.\n' };
    const project = { ...(await fromFolder(files, converting)), style: { looksAroundCode: true } };
    await ingested(project);
    const model = await modelOf(project, 'GitHub');
    const { pieces, shapes } = await compiledPieces(model, { keepsShapers: true });
    const [id, [file]] = [...pieces][0]!;
    const looks = shapes!
      .get(id)![0]!
      .filter(({ by }) => by.settings.includes('text-to-markdown/bold-and-italic'));
    expect(looks.map(({ start, end }) => file!.slice(start, end))).toEqual(['**the `x` flag**']);
  });
});
