import { describe, expect, it } from 'vite-plus/test';
import {
  body,
  render,
  bullet,
  cell,
  documentOf,
  inputFor,
  lastRow,
  nestedCell,
  row,
} from '../../test/document-text-input.ts';
import { rtfDocument } from '../../test/rtf-builder.ts';
import { renderText } from './document-text.ts';
import { measuredTables } from './measured-tables.ts';
import { settingLabel } from '../compile/register/setting-stop.ts';

/** A row whose two cells are one. */
const wide = (text: string) => row(cell(text, { merge: 'first' }), cell('', { merge: 'rest' }));

describe('tables', () => {
  it('writes the header, the alignment row and the body, set apart from the text around them', async () => {
    expect(
      await render([
        'Before',
        row(
          cell('Name'),
          cell('Value', { alignment: 'center' }),
          cell('Size', { alignment: 'right' }),
        ),
        row(
          cell('a'),
          cell('<$Scr_Cs::4>x<!$Scr_Cs::4>', { alignment: 'center' }),
          cell('', { alignment: 'right' }),
        ),
        'After',
      ]),
    ).toBe(
      'Before\n\n| Name | Value | Size |\n| :----- | :-----: | -----: |\n| a | `x` |  |\n\nAfter',
    );
  });

  it('runs the header to the first row without merged cells, and writes merged cells as ||', async () => {
    expect(
      await render([
        row(cell('Wide', { merge: 'first' }), cell('', { merge: 'rest' })),
        row(cell('l'), cell('r')),
        row(cell('Spans', { merge: 'first' }), cell('', { merge: 'rest' })),
      ]),
    ).toBe('| Wide ||\n| l | r |\n| :----- | :----- |\n| Spans ||');
  });

  it('lines up the dashes of a table of one row with its cells', async () => {
    const style = { tableDashes: 'columns' } as const;
    const input = inputFor({}, {});
    const { text } = await renderText(
      documentOf(rtfDocument(body([row(cell('one cell'), cell('b'))]))),
      { ...input, format: { ...input.format, markdown: style } },
      {},
    );
    expect(measuredTables(text!, style).text).toBe('| :------- | :-- |\n| one cell | b   |');
  });

  it('writes a caption from either side under the table, in place of the empty line on its side', async () => {
    expect(await render(['Text', '<$Scr_Ps::7>Above', row(cell('<!$Scr_Ps::7>t')), 'More'])).toBe(
      'Text\n| :----- |\n| t |\n[Above]\n\nMore',
    );
    expect(await render(['Text', row(cell('t')), '<$Scr_Ps::7>Below', '<!$Scr_Ps::7>More'])).toBe(
      'Text\n\n| :----- |\n| t |\n[Below]\nMore',
    );
  });

  it('writes a caption that is not next to a table as a plain line', async () => {
    expect(await render(['Text', '<$Scr_Ps::7>Lonely caption'])).toBe('Text\nLonely caption');
  });

  it('adds a space after cells aligned unlike the first row, under its first two cells only', async () => {
    expect(
      await render([
        row(
          cell('Wide', { alignment: 'center', merge: 'first' }),
          cell('', { merge: 'rest' }),
          cell('C', { alignment: 'right' }),
          cell('D', { alignment: 'right' }),
        ),
        row(cell('a'), cell('b'), cell('c'), cell('d')),
        row(cell('e'), cell('f'), cell(''), cell('h', { alignment: 'right' })),
      ]),
    ).toBe(
      '| Wide || C | D |\n| a  | b | c  | d |\n| :----- | :----- | :----- | :----- |\n| e  | f |  | h |',
    );
  });

  it('sets a table after a list apart once', async () => {
    expect(await render([bullet('item'), row(cell('t'))])).toBe('* item\n\n| :----- |\n| t |');
  });

  it('writes vertical merges, multi-paragraph and justified cells, and uneven rows as Scrivener does', async () => {
    expect(
      await render([
        row(cell('H1'), cell('H2')),
        row(cell('tall', { merge: 'top' }), cell('r1')),
        row(cell('', { merge: 'below' }), cell('r2')),
        row(cell('one\ntwo'), cell('j', { alignment: 'justified' })),
        row(cell('short')),
        row(cell('w1'), cell('w2'), cell('w3', { alignment: 'right' })),
      ]),
    ).toBe(
      '| H1 | H2 |\n| :----- | :----- |\n| tall | r1 | r2 |\n| one two  | j  |\n| short |\n| w1 | w2 | w3 |',
    );
  });

  it('writes each cell of a table inside a cell as a paragraph of the outer cell', async () => {
    expect(await render([row(cell('A'), nestedCell('Nest a table here', ['inner', 'last']))])).toBe(
      '| :----- | :----- |\n| A | Nest a table here inner last  |',
    );
  });

  it('writes a quote and a code block in a cell with no mark on their lines', async () => {
    const quote = '<$Scr_Ps::2>Quoted one\nQuoted two<!$Scr_Ps::2>';
    const code = '<$Scr_Ps::1>code<!$Scr_Ps::1>';
    expect(await render([row(cell(quote), cell(code))])).toBe(
      '| :----- | :----- |\n| Quoted one Quoted two  | ```code``` |',
    );
  });

  it('writes nothing for a line break in a cell, and one space after its text', async () => {
    const broken = { paragraphs: [{ rtf: 'one \\line two ' }] };
    expect(await render([row(broken, cell('b'))])).toBe('| :----- | :----- |\n| one two  | b |');
  });

  it('puts a caption between two tables under the second table', async () => {
    const lines = [lastRow(cell('a')), '<$Scr_Ps::7>Caption<!$Scr_Ps::7>', row(cell('b')), 'After'];
    expect(await render(lines)).toBe('| :----- |\n| a |\n| :----- |\n| b |\n[Caption]\n\nAfter');
  });

  it('keeps apart two tables with nothing between them', async () => {
    expect(await render([lastRow(cell('a')), row(cell('b'))])).toBe(
      '| :----- |\n| a |\n\n| :----- |\n| b |',
    );
  });

  it('takes the first row as the header where every row has merged cells', async () => {
    expect(await render([wide('x'), wide('y')])).toBe('| x ||\n| :----- | :----- |\n| y ||');
    const tall = [row(cell('t', { merge: 'top' }), cell('a'))];
    expect(await render([...tall, row(cell('', { merge: 'below' }), cell('b'))])).toBe(
      '| t | a | b |\n| :----- | :----- |',
    );
  });

  it('writes a cell of the first row that continues no row, and an alignment row with a justified cell', async () => {
    const first = row(cell('k', { merge: 'below' }), cell('x', { alignment: 'justified' }));
    expect(await render([first, row(cell('a'), cell('b'))])).toBe(
      '| k | x |\n| :----- | ----- |\n| a | b  |',
    );
  });

  it('writes the text of a paragraph style in a cell, up to the last cell of its range', async () => {
    const cells = [cell('<$Scr_Ps::5>x<!$Scr_Ps::5>'), cell('y')];
    const written = await render([row(...cells)]);
    expect(await render([row(cell('<$Scr_Ps::5>x'), cell('<!$Scr_Ps::5>y'))])).toBe(written);
    expect(written).toBe('| :----- | :----- |\n| {==x==} | y |');
    expect(await render([row(cell('<$Scr_Ps::5>x'), cell('y')), '<!$Scr_Ps::5>z'])).toBe(
      '| :----- | :----- |\n| {==x | y==} |\n\nz',
    );
    expect(await render([row(cell('<$Scr_Ps::5>x'), cell('')), '<!$Scr_Ps::5>z'])).toBe(
      '| :----- | :----- |\n| {==x |  |\n\nz',
    );
  });

  it('writes each paragraph of a cell on its own line with no conversion', async () => {
    const table = [
      row(cell('w', { merge: 'first' }), cell('', { merge: 'rest' })),
      row(cell('one\ntwo'), cell('b | c')),
      row(nestedCell('x', ['in', 'out'])),
    ];
    expect(await render(['Before', ...table, 'After'], { convertLists: false })).toBe(
      'Before\nw\none\ntwo\nb | c\nx\nin\nout\nAfter',
    );
  });

  it.each([
    ['under the table', [row(cell('x'), cell('<$Scr_Ps::5>y')), 'in style<!$Scr_Ps::5>']],
    ['from above the table', ['<$Scr_Ps::5>a', row(cell('x'), cell('<!$Scr_Ps::5>y')), 'z']],
  ])('stops on a paragraph style that crosses the edge of a table, %s', async (_, lines) => {
    await expect(render(lines)).rejects.toThrow(settingLabel('text-to-markdown/cell-styles'));
  });

  it('writes a quote in a cell with no mark, where the table is not converted', async () => {
    const quote = '<$Scr_Ps::2>one\ntwo<!$Scr_Ps::2>';
    const lines = ['<$Scr_Ps::2>before<!$Scr_Ps::2>', row(cell(quote)), 'after'];
    expect(await render(lines, { convertLists: false })).toBe('> before\none\ntwo\nafter');
  });

  it('takes a style from above the table that ends in a later cell and writes no text after its own', async () => {
    const lines = ['<$Scr_Ps::2>a', row(cell('x'), cell('<!$Scr_Ps::2>y')), 'z'];
    expect(await render(lines)).toBe('> a\n\n| :----- | :----- |\n| x | y |\n\nz');
  });

  it('ends a style above the table that ends at the start of its first cell', async () => {
    expect(await render(['<$Scr_Ps::5>a', row(cell('<!$Scr_Ps::5>x'))])).toBe(
      '{==a==}\n\n| :----- |\n| x |',
    );
  });

  it('keeps the text of a first cell that continues no row, with no conversion', async () => {
    const lines = [row(cell('k', { merge: 'below' }), cell('x')), row(cell('a'), cell('b'))];
    expect(await render(lines, { convertLists: false })).toBe('k\nx\na\nb');
  });
});
