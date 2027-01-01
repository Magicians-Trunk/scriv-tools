import { describe, expect, it } from 'vite-plus/test';
import { again, taken } from '../../test/ingest-again.ts';
import { compiled } from '../../test/ingested-folder.ts';
import { blocksTaken, SPACINGS } from '../../test/random-blocks.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';
import { markdownTree } from './markdown-tree.ts';
import { looksByLine } from './own-lines.ts';

/** A project in a format that has each paragraph on its own line, which took a file in once. */
const inLines = (text: string) => blocksTaken(text, SPACINGS.unspaced);

/** Text whose line ends stand beside each inline form, or in it. */
const INLINE = [
  ['bold text', '**a\nb**'],
  ['italic text', '*a\nb*'],
  ['bold text in italic text', '*a **b\nc** d*'],
  ['a code span', '`a\nb`'],
  ['HTML', '<b>a\nb</b>'],
  ['a line break in HTML', 'a <br>\nb'],
  ['an image', 'a ![i](x.png)\nb'],
  ['an image alone on its line', 'a\n![i](x.png)'],
  ['the text of an image', '![a\nb](x.png)'],
  ['a link', '[a\nb](http://x.y)'],
  ['struck text', '~~a\nb~~'],
  ['a hard break', 'a\\\nb'],
  ['the words of a link by reference', '[a][r]\nb\n\n[r]: http://x.y'],
  ['a comment', 'x <!-- a\nb --> y'],
] as const;

describe('ingestByRules again: a format that has each paragraph on its own line', () => {
  it.each([
    ['empty lines between two paragraphs', 'a\n\n\n\nb'],
    ['an empty line and a line end', 'a\n\nb\nc'],
    ['empty lines after a heading', '# A\n\n\na\n\n\nb'],
    ['an empty line after a heading and its text', '# A\na\n\nb'],
    ['a paragraph after a quote', '> a\n> b\n\nc'],
    ['a list after a quote and a paragraph', '> a\n\nb\n\n* c\n\nd'],
    ['a paragraph between two quotes', '> a\n\nb\n\n> c'],
    ['empty lines at the end', 'a\n\n\n'],
    ['a line that Markdown reads as a list where it stands alone', 'a\n1986. b\n\nc'],
  ])('changes nothing for %s', async (_, text) => {
    const project = await inLines(text);
    const before = await compiled(project);
    const result = await again(project);
    expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0, files: before });
  });

  it.each([
    ['one', 'a\n\nb\nc', 'a\nb\nc', '1 empty line'],
    ['two', 'a\n\n\nb\nc', 'a\nb\nc', '2 empty lines'],
    ['one in each place', 'a\n\nb\n\nc', 'a\nb\nc', '2 empty lines'],
    ['one beside a new paragraph', 'a\n\nnew\nb\nc', 'a\nnew\nb\nc', '1 empty line'],
  ])('names the empty lines that it does not keep: %s', async (_, now, gives, count) => {
    const project = await inLines('a\n\nb\n\nc');
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': gives } });
    expect(result.writtenOtherwise).toEqual([
      `a.md: The compile writes each paragraph on its own line, so the project does not keep ${count} between paragraphs.`,
    ]);
  });

  it('names an empty line after a quote that it does not keep', async () => {
    const project = await inLines('a\n\n> q\n\nb\n\nc');
    const result = await again(project, { 'a.md': 'a\n> q\n\nb\nc new' });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': 'a\n> q\nb\nc new' } });
    expect(result.writtenOtherwise).toEqual([
      expect.stringContaining('does not keep 1 empty line between paragraphs'),
    ]);
  });

  it('names the lines that it counts once, and an empty line at another place too', async () => {
    const project = await inLines('a\n\n# H\n\nb\n\nc');
    const was = (await compiled(project))['a.md']!;
    const now = was.replace('# H', '\n\n\n# H').replace('b\nc', 'b\n\nc');
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': was } });
    expect(result.writtenOtherwise).toEqual([
      expect.stringContaining('does not keep 1 empty line between paragraphs'),
      expect.stringMatching(/leaves out empty lines before 1 block/),
    ]);
  });

  it('takes out an empty line that the item holds as an empty paragraph', async () => {
    const project = await blocksTaken('a\n\nb\n\nc', SPACINGS['unspaced, typed']);
    expect(await compiled(project)).toEqual({ 'a.md': 'a\n\nb\n\nc' });
    const result = await again(project, { 'a.md': 'a\nb\n\nc' });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': 'a\nb\n\nc' } });
  });

  it.each([
    ['text', 'a\n\nb', 'b\n\nend', 'b\nend'],
    ['text that changed', 'a\n\nb', 'b\n\nend', 'b new\nend'],
    ['text below HTML', 'a\n\n<p>x</p>\n\nb', 'b\n\nend', 'b\nend'],
  ])(
    "names an empty line that goes between the format's own text and %s",
    async (_, file, was, now) => {
      const project = await blocksTaken(file, SPACINGS['unspaced, suffix']);
      const before = await compiled(project);
      const result = await again(project, { 'a.md': before['a.md']!.replace(was, now) });
      expect(result).toMatchObject({ changedItems: 0, files: before });
      expect(result.leftOut).toEqual([
        'a.md: its changes stay out, since a project can\'t keep "end" apart from the text that they put beside it.',
      ]);
    },
  );

  it.each(['spaced', 'spaced, rich'] as const)(
    'takes out all the text after a quote, whose mark stays on the last line: %s',
    async (name) => {
      for (const after of ['q', '* q']) {
        const project = await blocksTaken(`p\n\n> a\n\n${after}`, SPACINGS[name]);
        const now = (await compiled(project))['a.md']!.replace(after, '');
        const result = await again(project, { 'a.md': now });
        expect(result).toMatchObject({ leftOut: [], files: { 'a.md': 'p\n\n> a\n' } });
      }
    },
  );

  it.each([
    ['spaced', '\n\nq'],
    ['unspaced, rich', '\n\n|'],
  ] as const)(
    'takes in a row with no bar at its end, in a table of raw markup, in the %s format',
    async (name, after) => {
      const table = '| a |\n| :----- |\n| [b](https://a.example "t") |';
      const project = await blocksTaken(`${table}\n\n${table}\n\nq`, SPACINGS[name]);
      const now = (await compiled(project))['a.md']!.replace(after, `\nnew${after}`);
      const result = await again(project, { 'a.md': now });
      expect(result).toMatchObject({ leftOut: [], files: { 'a.md': now } });
    },
  );

  it.each(INLINE)('changes nothing for a line end at %s', async (_, inline) => {
    const project = await inLines(`p\n\n${inline}\n\nq`);
    const before = await compiled(project);
    const result = await again(project);
    expect(result).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0, files: before });
  });

  it.each(INLINE)('takes in an edit elsewhere, beside a line end at %s', async (_, inline) => {
    for (const text of [`p\n\n${inline}\n\nq`, `p\n${inline}\nq`]) {
      const project = await inLines(text);
      const was = (await compiled(project))['a.md']!;
      const result = await again(project, { 'a.md': `${text} new` });
      expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
      expect(result.files).toEqual({ 'a.md': `${was} new` });
    }
  });

  it.each([
    ['comes', 'a\n\nb', 'a\n\nnew\n\nb', 'a\nnew\nb'],
    ['goes', 'a\n\nb\n\nc', 'a\n\nc', 'a\nc'],
    ['parts in two', 'a b\n\nc', 'a\nb\n\nc', 'a\nb\nc'],
  ])('writes no empty line where a paragraph %s', async (_, was, now, gives) => {
    const project = await inLines(was);
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': gives } });
  });

  it('takes in an edit of a paragraph after a quote, and of the quote', async () => {
    const project = await inLines('> a\n> b\n\nq');
    const result = await again(project, { 'a.md': '> a\n> b\n\nq new' });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': '> a\n> b\nq new' } });
    const other = await again(project, { 'a.md': '> a\n> b two\n\nq new' });
    expect(other).toMatchObject({ leftOut: [], files: { 'a.md': '> a\n> b two\nq new' } });
  });

  it('takes in an edit of each line of a run of paragraphs', async () => {
    const project = await inLines('# A\n\none\n\ntwo\n\n* c');
    const now = '# A\nother\nwords\n\n* c';
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1 });
    expect(result.files['a.md']).toContain('other\nwords');
  });

  it('keeps the lines of a paragraph as one block in a format that sets paragraphs apart', async () => {
    const project = await taken({ 'a.md': 'a\n\nb\n' });
    const result = await again(project, { 'a.md': 'a\n\nb\nc\n' });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': 'a\n\nb c\n' } });
  });
});

describe('the uncompile of a format that has each paragraph on its own line', () => {
  it.each([
    ['an empty line between two paragraphs', 'one\n\ntwo\nthree'],
    ['two empty lines', 'one\n\n\ntwo\nthree'],
    ['an empty line below the second', 'one\ntwo\n\nthree'],
    ['an empty line in each place', 'one\n\ntwo\n\nthree'],
    ['a new paragraph with empty lines around it', 'one\n\nnew\n\ntwo\nthree'],
    ['a new paragraph with an empty line above', 'one\n\nnew\ntwo\nthree'],
    ['a new paragraph with an empty line below', 'one\nnew\n\ntwo\nthree'],
    ['an empty line and another word', 'one\n\ntwo more\nthree'],
    ['an empty line and another word above', 'one more\n\ntwo\nthree'],
    ['an empty line in the place of a paragraph', 'one\n\nthree'],
    ['a new paragraph at the end', 'one\ntwo\nthree\n\nnew'],
    ['a new paragraph at the start', 'new\n\none\ntwo\nthree'],
    ['math in lines', 'one\n$$\na\n\nb\n$$\ntwo\nthree'],
  ])('brings in %s as it stands', async (_, text) => {
    const project = await inLines('one\n\ntwo\n\nthree');
    expect(await compiled(project)).toEqual({ 'a.md': 'one\ntwo\nthree' });
    const result = await uncompiled(project, { 'a.md': text });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': text } });
  });

  it.each([
    ['a heading', '# H', '# H\nnew\none\ntwo'],
    ['a list', '* l', '* l\n\nnew\none\ntwo'],
    ['a table', '| a |\n| :----- |\n| b |', '| a |\n| :----- |\n| b |\n\nnew\none\ntwo'],
    ['a quote, with an empty line after it', '> q', '> q\n\none\ntwo'],
    ['a quote, with an empty line and a new line', '> q', '> q\n\nnew\none\ntwo'],
  ])('brings in a line right below %s', async (_, above, text) => {
    const project = await inLines(`${above}\n\none\n\ntwo`);
    const result = await uncompiled(project, { 'a.md': text });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': text } });
  });

  it('brings in an empty line after a hard line break, in lines right above HTML', async () => {
    const project = await inLines('a\\\nb\n\n<p>x</p>\n\nc');
    const text = 'a\\\n\nb\n<p>x</p>\nc';
    const result = await uncompiled(project, { 'a.md': text });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': text } });
  });

  it.each([
    ['its first empty line', 'one\ntwo\n\nthree'],
    ['its last empty line', 'one\n\ntwo\nthree'],
    ['each empty line', 'one\ntwo\nthree'],
  ])('takes out %s', async (_, text) => {
    const project = await inLines('one\n\ntwo\n\nthree');
    await uncompiled(project, { 'a.md': 'one\n\ntwo\n\nthree' });
    const result = await uncompiled(project, { 'a.md': text });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': text } });
  });

  it.each(INLINE)('brings in an edit elsewhere, beside a line end at %s', async (_, inline) => {
    const project = await inLines(`p\n\n${inline}\n\nq`);
    const was = (await compiled(project))['a.md']!;
    const result = await uncompiled(project, { 'a.md': `${was} new` });
    expect(result).toMatchObject({ leftOut: [], changedItems: 1, files: { 'a.md': `${was} new` } });
  });
});

describe('ingestByRules again: a quote with a block that is no paragraph', () => {
  it.each(['> ***\n> a', '> ```\n> code\n> ```\n>\n> a'])(
    'takes in an edit of the line under %j, and changes nothing else',
    async (quote) => {
      const project = await inLines(`${quote}\n\nb`);
      expect(await compiled(project)).toEqual({ 'a.md': `${quote}\nb` });
      const files = { 'a.md': `${quote}\nb new` };
      expect(await again(project, files)).toMatchObject({ leftOut: [], changedItems: 1, files });
    },
  );
});

describe('looksByLine', () => {
  it('leaves HTML, which has no look, as it stands', () => {
    const text = '<div>\n**a\nb**\n</div>';
    expect(looksByLine(text, markdownTree(text).children)).toBe(text);
  });
});
