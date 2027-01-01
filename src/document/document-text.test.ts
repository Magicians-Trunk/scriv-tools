import { escapeText } from '../rtf/rtf-text.ts';
import { rtfDocument } from '../../test/rtf-builder.ts';
import { describe, expect, it } from 'vite-plus/test';
import { renderText } from './document-text.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import {
  inlines,
  link,
  body,
  documentOf,
  inputFor,
  render,
  renderDocument,
  bullet,
  cell,
  row,
} from '../../test/document-text-input.ts';
import type { Rtf } from '../../test/document-text-input.ts';

const struck = (text: string): Rtf => ({ rtf: `{\\strike ${escapeText(text)}}` });

/** A document's text with each plain document link the compile would write rewritten. */
async function plainLinksRewritten(paragraph: Rtf): Promise<string> {
  const document = documentOf(rtfDocument(body([paragraph])));
  const { text } = await renderText(document, inputFor({}, {}), {});
  return text!.writeLinks(() => ({ text: 'named', ref: '' })).text;
}

describe('renderText', () => {
  it('has no text without paragraphs, and has text in a paragraph with nothing to write', async () => {
    expect(await render([])).toBeUndefined();
    // A paragraph whose text a style deletes.
    expect(await render(['<$Scr_Cs::8>gone<!$Scr_Cs::8>'])).toBe('');
  });

  it('emits a paragraph style prefix once where its range opens, and drops markers', async () => {
    expect(
      await render([
        '<$ScrKeepWithNext><$Scr_H::1><$Scr_Ps::0>Title',
        '<!$Scr_H::1><!$Scr_Ps::0>Body',
        '<$Scr_Ps::6>Unstyled<!$Scr_Ps::6>',
      ]),
    ).toBe('# Title\nBody\nUnstyled');
  });

  it('ends a range on its last paragraph, and drops the suffix after an empty one', async () => {
    expect(
      await render([
        '<$Scr_Ps::1>one',
        'two',
        '<!$Scr_Ps::1>after',
        '<$Scr_Ps::1>three',
        '',
        '<!$Scr_Ps::1>end',
      ]),
    ).toBe('\t```one\n\ttwo```\nafter\n\t```three\n\nend');
    expect(await render(['<$Scr_Ps::1>open to the end'])).toBe('\t```open to the end```');
    expect(await render(['<$Scr_Ps::1>mid<!$Scr_Ps::1> rest'])).toBe('\t```mid``` rest');
  });

  it('ignores markers for styles the document does not list, and writes an ending with no style open as it is', async () => {
    expect(await render(['<$Scr_Ps::12>plain<!$Scr_Ps::12> and <!$Scr_Cs::4>closed'])).toBe(
      'plain and <!$Scr_Cs::4>closed',
    );
  });

  it('opens a paragraph-only style before character styles opened at the paragraph start', async () => {
    expect(await render(['<$Scr_Cs::5><$Scr_Ps::9>Tip<!$Scr_Cs::5> body<!$Scr_Ps::9>'])).toBe(
      '<{==Tip==} body>',
    );
    expect(await render(['<$Scr_Ps::9>plain<!$Scr_Ps::9>'])).toBe('<plain>');
  });

  it("writes a style's paragraph prefix after its own prefix, where the style opens", async () => {
    expect(await render(['<$Scr_Ps::10>one', 'two<!$Scr_Ps::10>'])).toBe('[list]- one\n- two');
    expect(await render(['a <$Scr_Ps::10>b', 'c<!$Scr_Ps::10>'])).toBe('a [list]b\n- c');
  });

  it('prefixes every non-empty line of block quotes and paragraph-prefix styles', async () => {
    expect(await render(['<$Scr_Ps::2>quoted', '', 'more<!$Scr_Ps::2>'])).toBe(
      '> quoted\n\n> more',
    );
    expect(await render(['<$Scr_Ps::3>marked<!$Scr_Ps::3>'])).toBe('| marked');
  });

  it('wraps code spans, drops empty runs, and closes a run at each paragraph end', async () => {
    expect(await render(['Run <$Scr_Cs::4>make check<!$Scr_Cs::4> now'])).toBe(
      'Run `make check` now',
    );
    expect(await render(['<$Scr_Cs::4><$Scr_Ps::0>makefile<!$Scr_Cs::4> notes'])).toBe(
      '`# makefile` notes',
    );
    expect(await render(['<$Scr_Cs::4>first', '', 'last<!$Scr_Cs::4>'])).toBe('`first`\n\n`last`');
    expect(await render(['x<$Scr_Cs::5><!$Scr_Cs::5>y <$Scr_Cs::5>hi<!$Scr_Cs::5>'])).toBe(
      'xy {==hi==}',
    );
  });

  it('writes the whitespace at the end of a code span after its backtick, not after a link', async () => {
    expect(
      await render(['Mark <$Scr_Cs::4>* <!$Scr_Cs::4>, then <$Scr_Cs::4>> <!$Scr_Cs::4> once']),
    ).toBe('Mark `*` , then `>`  once');
    const linked = inlines('<$Scr_Cs::4>see ', link('scrivlnk://D1', 'doc '), '<!$Scr_Cs::4> b');
    expect(await render([linked])).toBe('`see doc ` b');
    expect(await render(['a <$Scr_Cs::4> <!$Scr_Cs::4> b'])).toBe('a ` ` b');
  });

  it('converts lists, numbering each run and setting it apart with empty lines', async () => {
    expect(
      await render([
        'Before',
        bullet('one'),
        bullet('two'),
        'Between',
        bullet('first', '1.'),
        bullet('second', 'b.'),
        '',
        bullet('again', 'iv)'),
      ]),
    ).toBe('Before\n\n* one\n* two\n\nBetween\n\n1. first\n2. second\n\n1. again');
  });

  it('removes inline footnotes and annotations when the options say so', async () => {
    expect(
      await render(['A{\\Scrv_fn=note\\end_Scrv_fn} B{\\Scrv_annot \\text=x\\end_Scrv_annot}']),
    ).toBe('A B');
  });

  it('keeps footnotes, annotations and Preserve Formatting when asked', async () => {
    expect(
      await render(
        [
          'A{\\Scrv_fn=note\\end_Scrv_fn} B{\\Scrv_annot \\color={\\R=1} \\text=x\\end_Scrv_annot} ' +
            '{\\Scrv_ps=*raw*\\end_Scrv_ps}',
        ],
        { removeFootnotes: false, removeAnnotations: false },
      ),
    ).toBe('A[^1:note] B{>>x<<} *raw*');
  });

  it('styles footnote text, carries a character style across its edges, and drops a deleted note', async () => {
    const on = { removeFootnotes: false };
    expect(await render(['a{\\Scrv_fn=see <$Scr_Cs::4>x<!$Scr_Cs::4>\\end_Scrv_fn} b'], on)).toBe(
      'a[^1:see `x`] b',
    );
    expect(await render(['<$Scr_Cs::5>a{\\Scrv_fn=n\\end_Scrv_fn}b<!$Scr_Cs::5>'], on)).toBe(
      '{==a[^1:{==n==}]b==}',
    );
    expect(await render(['a{\\Scrv_fn=<$Scr_Cs::5>n\\end_Scrv_fn}b<!$Scr_Cs::5>'], on)).toBe(
      'a[^1:{==n==}]{==b==}',
    );
    expect(await render(['a{\\Scrv_fn=<$Scr_Cs::8>gone\\end_Scrv_fn}<!$Scr_Cs::8> b'], on)).toBe(
      'a b',
    );
    expect(await render(['<$Scr_Cs::5>a{\\Scrv_fn=n<!$Scr_Cs::5>\\end_Scrv_fn}b'], on)).toBe(
      '{==a[^1:{==n==}]==}b',
    );
  });

  it('writes nothing for a removed footnote that runs across paragraphs', async () => {
    expect(await render(['a{\\Scrv_fn=open', 'close\\end_Scrv_fn}b'])).toBe('ab');
  });

  it('deletes struck-through text when asked, and keeps it otherwise', async () => {
    const text = inlines('keep ', struck('gone'), ' kept');
    expect(await render([text])).toBe('keep gone kept');
    expect(await render([text], { deleteStruckThrough: true })).toBe('keep  kept');
  });

  it('deletes strike-through that cuts across markup before it reads the markup', async () => {
    const cut = inlines('<$Scr_', struck('Cs::1>gone'), 'kept');
    expect(await render([cut])).toBe('```gonekept```');
    const deleting = { deleteStruckThrough: true };
    expect(await render([cut], deleting)).toBe('<$Scr_kept');
    expect(await render([row({ paragraphs: [cut] })], deleting)).toBe('| :----- |\n| <$Scr_kept |');
    const across = [inlines('a{\\Scrv_fn=', struck('one\\end_Scrv_fn}')), 'two\\end_Scrv_fn} b'];
    expect(await render(across, { ...deleting, removeFootnotes: false })).toBe('a[^1:\n\ttwo] b');
  });

  it('writes links as Markdown when asked, and linked comments by the format', async () => {
    const text = inlines(
      link('https://x.test', 'web'),
      ' ',
      link('scrivlnk://D1', 'doc'),
      ' ',
      link('scrivcmt://C1', 'noted'),
      ' ',
      link('scrivcmt://C2', 'lost'),
    );
    expect(await render([text])).toBe('web doc noted lost');
    // A plain link keeps its place for the compile to rewrite, unless a style deletes it.
    expect(await plainLinksRewritten(inlines('see ', link('scrivlnk://D1', 'doc')))).toBe(
      'see named',
    );
    const gone = inlines('see <$Scr_Cs::8>', link('scrivlnk://D1', 'doc'), '<!$Scr_Cs::8>');
    expect(await plainLinksRewritten(gone)).toBe('see ');
    expect(await render([text], { convertLinks: true, removeComments: false })).toBe(
      '[web](https://x.test) [doc][] noted (a comment) lost ()',
    );
  });

  it('writes one note for a comment or a linked footnote across paragraphs, after its last', async () => {
    const across = [
      inlines('a ', link('scrivcmt://C1', 'one')),
      inlines(link('scrivcmt://C1', 'two'), ' b'),
    ];
    expect(await render(across, { removeComments: false })).toBe('a one\ntwo (a comment) b');
    const document = documentOf(rtfDocument(body(across)));
    document.comments[0]!.footnote = true;
    expect(await renderDocument(document, { removeFootnotes: false })).toBe('a one\ntwo[^fn1] b');
  });

  it('keeps line breaks in a paragraph, and continues a list item on a tab-indented paragraph', async () => {
    expect(await render([bullet(`a${LINE_BREAK}${LINE_BREAK}b`)])).toBe('* a\n\n\tb');
    expect(await render([`one${LINE_BREAK}two`, bullet(`item${LINE_BREAK}more`)])).toBe(
      `one${LINE_BREAK}two\n\n* item\n\n\tmore`,
    );
  });

  it('indents nested lists four spaces a level, numbering each level and kind apart', async () => {
    expect(
      await render([
        bullet('one'),
        bullet('inner', '◦', 1),
        bullet('inner two', '◦', 1),
        bullet('two'),
        bullet('first', '1.'),
        bullet('sub', 'a.', 1),
        bullet('second', '2.'),
      ]),
    ).toBe('* one\n    * inner\n    * inner two\n* two\n1. first\n    1. sub\n2. second');
  });

  it('writes a heading style starting on a list item as the marker and the text', async () => {
    expect(await render([bullet('<$Scr_Ps::0>Heading item'), '<!$Scr_Ps::0>After'])).toBe(
      '* •\tHeading item\n\nAfter',
    );
    expect(await render([bullet('<$Scr_Ps::0>Numbered', '1.'), '<!$Scr_Ps::0>After'])).toBe(
      '1. 1.\tNumbered\n\nAfter',
    );
  });

  it('leaves out text in a deleting style, and the lines it empties', async () => {
    expect(
      await render([
        'Kept',
        '<$Scr_Ps::8>gone',
        '<!$Scr_Ps::8>Also <$Scr_Cs::8>gone<!$Scr_Cs::8>kept',
      ]),
    ).toBe('Kept\nAlso kept');
  });

  it('replaces every empty line with the blank line separator', async () => {
    expect(
      await render(
        ['a', '', '<$Scr_Ps::2>', '<!$Scr_Ps::2>b'],
        {},
        { blankLineSeparator: '* * *' },
      ),
    ).toBe('a\n* * *\n* * *\nb');
  });

  it('writes the separator for an empty line in a style whose range holds no content', async () => {
    const layout = { blankLineSeparator: '* * *', ignoreStyledBlankLines: true };
    expect(await render(['a', '', '<$Scr_Ps::2>', '<!$Scr_Ps::2>b'], {}, layout)).toBe(
      'a\n* * *\n* * *\nb',
    );
  });

  it('keeps an empty line in a style whose range holds a line of spaces, ignoring blank lines using styles', async () => {
    const layout = { blankLineSeparator: '* * *', ignoreStyledBlankLines: true };
    expect(await render(['a', '', '<$Scr_Ps::2>', ' <!$Scr_Ps::2>', 'b'], {}, layout)).toBe(
      'a\n* * *\n\n>  \nb',
    );
  });

  it('counts each level through the run of a list, across shallower items between', async () => {
    expect(
      await render([
        bullet('a', '•'),
        bullet('one', '1.', 1),
        bullet('b', '•'),
        bullet('two', '1.', 1),
      ]),
    ).toBe('* a\n    1. one\n* b\n    2. two');
  });

  it.each([
    [
      undefined,
      'a list item with no list definition. No change to the project or its settings gets past this stop',
    ],
    [255, 'a list level with no marker. Give the list level a marker'],
  ])('stops on a list item whose format is %s', async (levelFormat, feature) => {
    // A list item in list 9, which the document defines only when there is a format to give it.
    const lists =
      levelFormat === undefined
        ? ''
        : `{\\*\\listtable{\\list{\\listlevel\\levelnfc${levelFormat}{\\leveltext\\'00;}}\\listid9}}` +
          '{\\*\\listoverridetable{\\listoverride\\listid9\\ls9}}';
    const source = `{\\rtf1\\ansi${lists}\\pard\\ls9\\ilvl0 {\\listtext\t\t}x}`;
    await expect(renderDocument(documentOf(source))).rejects.toThrow(`Unsupported: ${feature}`);
  });

  // As Scrivener 3.5.2 compiled the sitting's q2 project, with list conversion off.
  it('writes list items as plain lines after their markers when list conversion is off', async () => {
    expect(
      await render(['Before', bullet('one'), bullet('two', '2.'), bullet('in', '◦', 1), 'After'], {
        convertLists: false,
      }),
    ).toBe('Before\n\t•\tone\n\t2.\ttwo\n\t◦\tin\nAfter');
  });
});

/** Bold text, as RTF writes it. */
const bold = (text: string): Rtf => ({ rtf: `{\\b ${escapeText(text)}}` });

describe('converting rich text to MultiMarkdown', () => {
  const on = { richText: { escape: true } };

  it('escapes each mark that Markdown reads, and the start of a list', async () => {
    const marks = String.raw`a # > < | ^ ~ {b} & \ * _ [c] ${'`'}d${'`'} - + 1. e`;
    expect(await render([marks], on)).toBe(
      'a \\# \\> \\< \\| \\^ \\~ \\{b\\} &amp; \\\\ * \\_ \\[c\\] \\`d\\` - + 1. e',
    );
    expect(await render(['- a', '+ b', '12. c', '3) d', '---', '-5', '1.5'], on)).toBe(
      '\\- a\n\n\\+ b\n\n12\\. c\n\n3\\) d\n\n---\n\n-5\n\n1.5',
    );
    // The number and its dot are apart in the RTF, as a change of font leaves them.
    expect(await render([inlines('1', { rtf: '{\\fs30 . a}' })], on)).toBe('1\\. a');
    const linked = inlines(link('https://x.test', '1'), '. a');
    expect(await render([linked], on)).toBe('1\\. a');
    expect(await render([linked], { ...on, convertLinks: true })).toBe('[1](https://x.test). a');
    const unescaped = { richText: { escape: false } };
    expect(await render(['# a & b'], unescaped)).toBe('# a & b');
    expect(await render([row(cell('a | b'))], on)).toBe('| :----- |\n| a \\| b |');
  });

  it('keeps Preserve Formatting as typed where it is raw markup', async () => {
    const kept = ['{\\Scrv_ps=# *a*', inlines(bold('b'), '\\end_Scrv_ps}'), 'c *d*'];
    const raw = { richText: { escape: true, preservedRaw: true } };
    expect(await render(kept, raw)).toBe('# *a*\nb\n\nc \\*d\\*');
    const styled = ['{\\Scrv_ps=<$Scr_Cs::5>*a*<!$Scr_Cs::5>', '*b*\\end_Scrv_ps}'];
    expect(await render(styled, raw)).toBe('{==*a*==}\n*b*');
    expect(await render(kept, on)).toBe('\\# \\*a\\*\n\n**b**\n\nc \\*d\\*');
  });

  it('keeps a block of raw markup whole, whatever its lines hold', async () => {
    const raw = { richText: { escape: true, preservedRaw: true }, convertLinks: true };
    const table = [
      '{\\Scrv_ps=| a | b |',
      '|---|---|',
      '| <$projecttitle> | 2 |',
      inlines('| ', link('https://x.test', 'l_l'), ' | 3 |'),
      '| 4 | 5 |\\end_Scrv_ps}',
      'after_',
    ];
    expect(await render(table, raw)).toBe(
      '| a | b |\n|---|---|\n| <$projecttitle> | 2 |\n| [l_l](https://x.test) | 3 |\n| 4 | 5 |\n\nafter\\_',
    );
    const noted = ['{\\Scrv_ps=a*b{\\Scrv_fn=n*o\\end_Scrv_fn} c\\end_Scrv_ps}'];
    expect(await render(noted, { ...raw, removeFootnotes: false })).toBe('a*b[^1:n*o] c');
    const inPart = ['{\\Scrv_ps=a_b\\end_Scrv_ps} c_d', 'e'];
    expect(await render(inPart, raw)).toBe('a_b c\\_d\n\ne');
  });

  it('escapes the start of a footnote as the start of a line', async () => {
    expect(
      await render(['a{\\Scrv_fn=- note & x\\end_Scrv_fn} - b'], { ...on, removeFootnotes: false }),
    ).toBe('a[^1:\\- note &amp; x] - b');
  });

  it('writes raised and lowered text as plain words, inside bold too', async () => {
    const raised = inlines('x', { rtf: '{\\super 2 }' }, 'H', { rtf: '{\\sub 2}' }, 'O');
    expect(await render([raised], on)).toBe('x2 H2O');
    const shifted = inlines({ rtf: '{\\b m\\up6  2\\up0 \\dn6 3}' });
    expect(await render([shifted], on)).toBe('**m 23**');
    expect(await render([raised])).toBe('x2 H2O');
  });

  it('sets each paragraph apart from the next with one empty line', async () => {
    expect(await render(['one', 'two', '', 'three', bullet('item'), 'four'], on)).toBe(
      'one\n\ntwo\n\nthree\n\n* item\n\nfour',
    );
    expect(await render(['one', 'two'])).toBe('one\ntwo');
  });

  it('keeps the empty line between two paragraphs of a quote in the quote', async () => {
    expect(await render(['<$Scr_Ps::2>one', 'two<!$Scr_Ps::2>', 'three'], on)).toBe(
      '> one\n>\n> two\n\nthree',
    );
  });

  it('adds no empty line between the lines of a code block', async () => {
    expect(await render(['<$Scr_Ps::1>one', 'two<!$Scr_Ps::1>', 'three'], on)).toBe(
      '\t```one\n\ttwo```\n\nthree',
    );
  });

  it('marks bold inside a paragraph style, and writes none of what a style deletes', async () => {
    expect(await render([inlines('<$Scr_Ps::0>', bold('H'), '<!$Scr_Ps::0>')], on)).toBe(
      '\\# **H**',
    );
    expect(await render([inlines('a<$Scr_Cs::8>', bold('gone'), '<!$Scr_Cs::8>b')], on)).toBe('ab');
    expect(await render(['a<$Scr_Cs::8>gone<!$Scr_Cs::8>b'], on)).toBe('ab');
  });

  it('runs bold on straight across a change of formatting, and keeps leading space outside', async () => {
    expect(await render([inlines(bold('one'), { rtf: '{\\b\\fs30 two}' })], on)).toBe('**onetwo**');
    expect(await render([inlines('a', bold(' x'))], on)).toBe('a **x**');
  });
});
