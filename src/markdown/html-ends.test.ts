import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import { compiled } from '../../test/ingested-folder.ts';
import { blocksTaken, SPACING_NAMES, SPACINGS } from '../../test/random-blocks.ts';
import { uncompiled } from '../../test/uncompiled-again.ts';

const DIV = '<div>\none\ntwo\n</div>';

/** What the ingest says of empty lines that the project does not keep. */
const notKept = (lines: string) =>
  `a.md: The compile writes each paragraph on its own line, so the project does not keep ${lines}.`;

/** Raw markup, and a block that the compile writes right below it. */
const BESIDE = [
  ['HTML and text', `${DIV}\n\nText`],
  ['HTML and text with a look', `${DIV}\n\n*it* a`],
  ['HTML and a link', `${DIV}\n\n[l](http://x.y) a`],
  ['HTML and a code block', `${DIV}\n\n\`\`\`\na\n\`\`\``],
  ['HTML and a quote', `${DIV}\n\n> a`],
  ['HTML and a heading', `${DIV}\n\n# H\n\nText`],
  ['HTML and an image', `${DIV}\n\n![i](x.png)`],
  ['HTML and text with HTML in it', `${DIV}\n\na <b>b</b>\nc`],
  ['HTML and a line break', `${DIV}\n\na\\\nb`],
  ['HTML and more HTML', `${DIV}\n\n<p>a</p>`],
  ['HTML and a paragraph with a footnote', `${DIV}\n\na[^n]\n\n[^n]: b`],
  ['a comment and HTML', `<!-- c -->\n\n${DIV}\n\nText`],
  ['text with HTML in it and an image', 'a <b>b</b>\nc\n\n![i](x.png)'],
  ['two images', '![i](x.png)\n\n![j](y.png)'],
] as const;

describe('ingestByRules again: HTML in a format that has each paragraph on its own line', () => {
  it.each([
    ['in its lines', '<div>\none\n\ntwo\n</div>'],
    ['below its first line', '<div>\n\none\ntwo\n</div>'],
    ['beside another word', '<div>\none\n\nother\n</div>'],
    ['at each place', '<div>\n\none\n\ntwo\n\n</div>'],
  ])('leaves out an empty line %s, which ends the HTML', async (_, now) => {
    const project = await blocksTaken(`p\n\n${DIV}\n\nq`, SPACINGS.unspaced);
    const was = (await compiled(project))['a.md']!;
    const result = await again(project, { 'a.md': was.replace(DIV, now) });
    expect(result).toMatchObject({ changedItems: 0, files: { 'a.md': was } });
    expect(result.leftOut).toEqual([expect.stringContaining('It cannot map back: "<div>')]);
  });

  it('names an empty line that parts HTML in two blocks of HTML', async () => {
    const project = await blocksTaken(`p\n\n${DIV}\n\nq`, SPACINGS.unspaced);
    const was = (await compiled(project))['a.md']!;
    const text = was.replace('two\n', 'two\n\n');
    const result = await again(project, { 'a.md': text });
    expect(result).toMatchObject({ leftOut: [], changedItems: 0, files: { 'a.md': was } });
    expect(result.writtenOtherwise).toEqual([notKept('1 empty line beside HTML')]);
  });

  it.each([
    ['HTML', DIV, 'two\n', 'beside HTML'],
    ['two images', '![i](x.png)\n\n![j](y.png)', 'x.png)\n', 'between paragraphs'],
  ])(
    'names an empty line in %s of a format that sets text apart',
    async (_, markup, line, where) => {
      const project = await blocksTaken(`p\n\n${markup}\n\nq`, SPACINGS['unspaced, rich']);
      const was = (await compiled(project))['a.md']!;
      const result = await again(project, { 'a.md': was.replace(line, `${line}\n`) });
      expect(result).toMatchObject({ leftOut: [], changedItems: 0, files: { 'a.md': was } });
      expect(result.writtenOtherwise).toEqual([notKept(`1 empty line ${where}`)]);
    },
  );

  it.each(['unspaced', 'unspaced, rich', 'unspaced, typed', 'unspaced, suffix'] as const)(
    'takes in an edit of HTML: %s',
    async (spacing) => {
      const project = await blocksTaken(`p\n\n${DIV}\n\nq`, SPACINGS[spacing]);
      const was = (await compiled(project))['a.md']!;
      for (const text of [was.replace('two', 'other'), was.replace('</div>', '</section>')]) {
        const fresh = await blocksTaken(`p\n\n${DIV}\n\nq`, SPACINGS[spacing]);
        const result = await again(fresh, { 'a.md': text });
        expect(result).toMatchObject({ leftOut: [], files: { 'a.md': text } });
      }
    },
  );

  it.each(
    BESIDE.flatMap(([name, text]) =>
      (['unspaced', 'unspaced, rich'] as const).map((spacing) => [name, spacing, text] as const),
    ),
  )('changes nothing for %s, and takes in an edit elsewhere: %s', async (_, spacing, text) => {
    const file = `First.\n\n${text}\n\nq\n`;
    const project = await blocksTaken(file, SPACINGS[spacing]);
    const before = await compiled(project);
    const same = await again(project, { 'a.md': file });
    expect(same).toMatchObject({ leftOut: [], newItems: 0, changedItems: 0, files: before });
    const edited = await again(project, { 'a.md': file.replace('First.', 'First new.') });
    expect(edited).toMatchObject({
      leftOut: [],
      files: { 'a.md': before['a.md']!.replace('First.', 'First new.') },
    });
  });

  it('takes in an edit beside a footnote that stands right after HTML', async () => {
    const project = await blocksTaken(`p\n\n${DIV}\n\na[^n]\n\n[^n]: b`, SPACINGS.unspaced);
    const text = (await compiled(project))['a.md']!.replace('p\n', 'p new\n');
    const result = await again(project, { 'a.md': text });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': text } });
  });

  it('keeps an image in HTML as a line of it', async () => {
    const html = '<div>\n![i](x.png)\n</div>';
    const project = await blocksTaken(`p\n\n${html}\n\nq`, SPACINGS.unspaced);
    const text = (await compiled(project))['a.md']!.replace('p\n', 'p new\n');
    const result = await again(project, { 'a.md': text });
    expect(result).toMatchObject({ leftOut: [], writtenOtherwise: [], files: { 'a.md': text } });
  });

  it.each([
    ['text comes right above it', `First.\nnew\n${DIV}\nq`],
    ['a quote comes right below the text after it', `First.\n${DIV}\nq\n> new`],
    ['a heading comes right below the text after it', `First.\n${DIV}\nq\n# New`],
  ])('takes in and brings back HTML where %s, with no line end more', async (_, text) => {
    const file = `First.\n\n${DIV}\n\nq`;
    const taken = await again(await blocksTaken(file, SPACINGS.unspaced), { 'a.md': text });
    expect(taken).toMatchObject({ leftOut: [], files: { 'a.md': text } });
    const back = await uncompiled(await blocksTaken(file, SPACINGS.unspaced), { 'a.md': text });
    expect(back).toMatchObject({ leftOut: [], files: { 'a.md': text } });
  });

  it('takes in and brings back HTML whose first tag becomes text, with no line end more', async () => {
    const file = 'First.\n\n<div>\none\n</div>\n\nLast.';
    const text = 'First.\ndiv\none\n</div>\nLast.';
    const taken = await again(await blocksTaken(file, SPACINGS.unspaced), { 'a.md': text });
    expect(taken).toMatchObject({ leftOut: [], files: { 'a.md': text } });
    const back = await uncompiled(await blocksTaken(file, SPACINGS.unspaced), { 'a.md': text });
    expect(back).toMatchObject({ leftOut: [], files: { 'a.md': text } });
  });

  it.each(
    (['unspaced', 'unspaced, rich', 'unspaced, typed', 'spaced'] as const).flatMap((spacing) =>
      (
        [
          ['{1}', '{2}'],
          ['First.', 'First new.'],
          ['Last.', 'Last new.'],
        ] as const
      ).map((edit) => [spacing, ...edit] as const),
    ),
  )(
    'takes in and brings back a tag alone on its line, and an edit in it or beside it: %s, %s to %s',
    async (spacing, from, to) => {
      const file = 'First.\n\n<Foo bar={1} />\n\nLast.';
      const was = (await compiled(await blocksTaken(file, SPACINGS[spacing])))['a.md']!;
      const text = was.replace(from, to);
      const taken = await again(await blocksTaken(file, SPACINGS[spacing]), { 'a.md': text });
      expect(taken).toMatchObject({ leftOut: [], files: { 'a.md': text } });
      const back = await uncompiled(await blocksTaken(file, SPACINGS[spacing]), { 'a.md': text });
      expect(back).toMatchObject({ leftOut: [], files: { 'a.md': text } });
    },
  );

  it.each(['spaced', 'spaced, rich', 'unspaced', 'unspaced, rich'] as const)(
    'takes in and brings back a comment that loses its end, with no line end more: %s',
    async (spacing) => {
      const file = 'First.\n\n<!-- one -->\n\nLast.\n';
      const was = (await compiled(await blocksTaken(file, SPACINGS[spacing])))['a.md']!;
      const text = was.replace(' -->', '');
      const taken = await again(await blocksTaken(file, SPACINGS[spacing]), { 'a.md': text });
      expect(taken).toMatchObject({ leftOut: [], files: { 'a.md': text } });
      const back = await uncompiled(await blocksTaken(file, SPACINGS[spacing]), { 'a.md': text });
      expect(back).toMatchObject({ leftOut: [], files: { 'a.md': text } });
    },
  );

  it.each(['one', '<div>'])('brings back no empty line after %s in HTML', async (line) => {
    const project = await blocksTaken(`p\n\n${DIV}\n\nq`, SPACINGS.unspaced);
    const was = (await compiled(project))['a.md']!;
    const text = was.replace(`${line}\n`, `${line}\n\n`);
    const { leftOut, files } = await uncompiled(project, { 'a.md': text });
    expect(files['a.md']).toBe(leftOut.length > 0 ? was : text);
  });
});

const TABLE = '| a | b |\n| :----- | :----- |\n| c | d |';

/** A link with a title, which makes its block raw markup. */
const TITLED = '[l](https://e.example "t")';

const RAW_TABLE = `| a | b |\n| --- | --- |\n| ${TITLED} | e |`;

/** Blocks that a compile can write as one, or that Markdown can read in it as one. */
const AS_ONE = [
  ['two lists', '* a\n* b\n\n- c\n- d'],
  ['two numbered lists', '1. a\n2. b\n\n1) c\n2) d'],
  ['two quotes', '> a\n\n> b'],
  ['three quotes', '> a\n\n> b\n\n> c'],
  ['text below a table that is raw markup', `${RAW_TABLE}\n\ntext`],
  ['bold text over a line end before a table', `x **bold\nover** ${TITLED}\n\n${TABLE}`],
  [
    'bold text on two lines between HTML and a table',
    `${DIV}\n\nx **bold\nover** ${TITLED}\n\n${TABLE}`,
  ],
  [
    'italic text on two lines between two tables',
    `${RAW_TABLE}\n\n*it\nover* ${TITLED}\n\n${TABLE}`,
  ],
  ['italic text over a line end before a table', `*it\nover* ${TITLED}\n\n${TABLE}`],
  ['two quotes with text and a line break between them', '> a\n\ntext\\\nmore\n\n> b'],
  ['a table that is raw markup below another', `${RAW_TABLE}\n\n${RAW_TABLE}`],
  ['a link with a title below a table that is raw markup', `${RAW_TABLE}\n\n${TITLED} t`],
  ['struck text below a table that is raw markup', `${RAW_TABLE}\n\n~~[s](https://e.example)~~ t`],
  ['lists that are raw markup below HTML', `${DIV}\n\n- c\n- d\n\n* a\n* b`],
  ['a comment below HTML that ends at an empty line', '<p>x</p>\nlast\n\n<!-- a\n\nb -->'],
  ['a link over a line end below a quote', '> a\n\ntext [l\nm](http://x.y) b'],
] as const;

/**
 * Whether the page of the project is the file. A typed project has an empty paragraph between each
 * two paragraphs, so text over a line end is two paragraphs there.
 */
const isFile = (name: string, spacing: string) =>
  !(name.includes('over a line end before a table') && spacing === 'unspaced, typed');

describe('ingestByRules again: blocks that a compiled page has as one', () => {
  const cases = AS_ONE.flatMap(([name, blocks]) =>
    SPACING_NAMES.filter((spacing) => isFile(name, spacing)).map(
      (spacing) => [name, spacing, `p\n\n${blocks}\n\nq\n`] as const,
    ),
  );

  it.each(cases)('names no change of %s that nobody edited: %s', async (_, spacing, text) => {
    const project = await blocksTaken(text, SPACINGS[spacing]);
    const was = await compiled(project);
    expect(await again(project, { 'a.md': text })).toMatchObject({
      leftOut: [],
      changedItems: 0,
      newItems: 0,
      files: was,
    });
  });

  it.each(cases)('takes in an edit beside %s: %s', async (_, spacing, text) => {
    const was = (await compiled(await blocksTaken(text, SPACINGS[spacing])))['a.md']!;
    for (const page of [text, was]) {
      const project = await blocksTaken(text, SPACINGS[spacing]);
      const { leftOut, files } = await again(project, { 'a.md': page.replace(/^p$/m, 'new') });
      expect({ leftOut, files }).toEqual({
        leftOut: [],
        files: { 'a.md': was.replace(/^p$/m, 'new') },
      });
    }
  });

  it('says that the project does not keep quotes apart, where the compile writes them as one', async () => {
    const project = await blocksTaken('p\n\n> a\n>\n> b\n\nq\n', SPACINGS['spaced, rich']);
    const was = (await compiled(project))['a.md']!;
    expect(was).toBe('p\n\n> a\n> \n> b\n> \nq\n');
    const result = await again(project, { 'a.md': was.replace('\n> \n', '\n\n') });
    expect(result).toMatchObject({ leftOut: [], changedItems: 0, files: { 'a.md': was } });
    expect(result.writtenOtherwise).toEqual([
      'a.md: The compile writes quotes in a row as one, so the project does not keep them apart.',
    ]);
  });

  it('names an empty line at another place too, beside quotes that become one', async () => {
    const project = await blocksTaken('p\n\n> a\n>\n> b\n\nq\n\nr\n', SPACINGS['spaced, rich']);
    const was = (await compiled(project))['a.md']!;
    const now = was.replace('\n> \n', '\n\n').replace('\nr\n', '\n\nr\n');
    const result = await again(project, { 'a.md': now });
    expect(result).toMatchObject({ leftOut: [], files: { 'a.md': was } });
    expect(result.writtenOtherwise).toEqual([
      'a.md: The compile writes quotes in a row as one, so the project does not keep them apart.',
      'a.md: The compile leaves out empty lines before 1 block, the first on line 10.',
    ]);
  });
});
