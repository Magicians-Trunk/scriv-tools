import { describe, expect, it } from 'vite-plus/test';
import { again } from '../../test/ingest-again.ts';
import { compiled, inUse } from '../../test/ingested-folder.ts';
import { blocksTaken, SPACING_NAMES, SPACINGS } from '../../test/random-blocks.ts';

const DIV = '<div>\none\ntwo\n</div>';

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
    const project = await blocksTaken('p\n\n> a\n>\n> b\n\nq\n', SPACINGS['spaced, rich'], inUse);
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
