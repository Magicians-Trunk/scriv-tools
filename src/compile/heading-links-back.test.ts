import { describe, expect, it } from 'vite-plus/test';
import { layouts, LINKS, linkTo, mmd } from '../../test/compile-project.ts';
import { field, separators } from '../../test/fixture.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { leadsTo } from '../../test/link-check.ts';
import { bare, roundTrip } from '../../test/round-trip.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';

/** Bare sections whose titles have a prefix and a suffix on lines of their own, outside the hashes. */
const outside =
  (pandoc: boolean) =>
  (format: Scrformat): void => {
    bare(format);
    layouts(format).textSection.titles = {
      prefix: { text: 'Above\n', hashesInside: true },
      suffix: { text: '\nBelow', hashesInside: true },
    };
    mmd(format).usePandocSyntax = pandoc;
  };

const trip = (pandoc: boolean) => ({
  a: { text: `see ${linkTo('B', 'here')} now` },
  fixture: { format: outside(pandoc), compile: LINKS },
});

/** What each of the two items holds, and the titles of both. */
const held = ({ text, beta, titles }: Awaited<ReturnType<typeof roundTrip>>) => ({
  text,
  beta,
  titles,
});

describe('an edit beside a link to a heading with its prefix outside its hashes', () => {
  const asBefore = {
    text: ['see here now'],
    beta: ['Bee text'],
    titles: ['Alpha', 'Beta'],
  };

  it("comes back from the text of a link to GitHub's anchor", async () => {
    const back = await roundTrip({ ...trip(true), change: ['[here]', '[over there]'] });
    expect(held(back)).toEqual({ ...asBefore, text: ['see over there now'] });
    expect(back.links).toEqual(['over there']);
    expect(back.again).toBe(back.file);
    expect(leadsTo(back.again, 'over there')?.text).toBe('Beta');
  });

  it('stays out with a reason, in the text of a link by the name of the heading', async () => {
    const back = await roundTrip({ ...trip(false), change: ['[here]', '[over there]'] });
    expect(held(back)).toEqual(asBefore);
    expect(back.reasons.flat()).toContain('compiles-otherwise');
  });

  it.each([true, false])('comes back from the text under the heading, by %s', async (pandoc) => {
    const back = await roundTrip({ ...trip(pandoc), change: ['Bee text', 'Bee said'] });
    expect(held(back)).toEqual({ ...asBefore, beta: ['Bee said'] });
    expect(back.links).toEqual(['here']);
    expect(back.again).toBe(back.file);
  });

  it('comes back from the heading to the title of its item', async () => {
    const back = await roundTrip({
      ...trip(true),
      a: { text: 'no link' },
      change: ['# Beta', '# Gamma'],
    });
    expect(held(back)).toEqual({ ...asBefore, text: ['no link'], titles: ['Alpha', 'Gamma'] });
    expect(back.again).toBe(back.file);
  });

  it('stays out with a reason, in a heading that a link names', async () => {
    const back = await roundTrip({ ...trip(true), change: ['# Beta', '# Gamma'] });
    expect(held(back)).toEqual(asBefore);
    expect(back.reasons.flat()).toContain('compiles-otherwise');
  });

  it.each([
    ['Below\n\nsee', 'Below more\n\nsee'],
    ['Above\n# Beta', 'Over\n# Beta'],
  ])('stays out with a reason, in the prefix or the suffix: %j', async (was, put) => {
    const back = await roundTrip({ ...trip(true), change: [was, put] });
    expect(held(back)).toEqual(asBefore);
    expect(back.reasons.flat()).toContain('layout-text');
  });
});

it('a file of headings with their prefix outside their hashes compiles to itself after an ingest', async () => {
  const items = [
    { id: 'A', title: 'Alpha', text: 'One' },
    { id: 'B', title: 'Beta', text: `see ${linkTo('A', 'here')}` },
  ];
  const { file, again, items: made } = await ingestTrip(outside(true), items, LINKS);
  expect(again).toBe(file);
  expect(made).toEqual([
    ['Alpha', 'One'],
    ['Beta', 'see here'],
  ]);
});

/** Bare sections of text alone, with a single return between them. */
function singleReturns(format: Scrformat): void {
  bare(format);
  layouts(format).textSection.include = { text: true };
  format.separatorSettings.textSeparators = separators('Single');
}

describe('text on either side of a single return after an empty line', () => {
  it('comes back to its own item', async () => {
    const fixture = { format: singleReturns };
    const a = { text: 'One\\\n' };
    const first = await roundTrip({ a, fixture, change: ['One', 'One more'] });
    expect(first.compiled).toBe('One\n\nBee text');
    expect([first.text, first.beta]).toEqual([['One more'], ['Bee text']]);
    expect(first.again).toBe(first.file);
    const second = await roundTrip({ a, fixture, change: ['Bee text', 'Bee said'] });
    expect([second.text, second.beta]).toEqual([['One'], ['Bee said']]);
    expect(second.again).toBe(second.file);
  });
});

/** Titled sections with a single return between them. */
function titledReturns(format: Scrformat): void {
  singleReturns(format);
  layouts(format).textSection.include = { titles: true, text: true };
}

describe('an ingest of a single return after an empty line', () => {
  it.each([
    ['One\n\ntwo', ['One', '', 'two']],
    ['One\n\n\ntwo', ['One', '', '', 'two']],
    ['One  \ntwo', ['One  ', 'two']],
    ['> q\n\ntwo', ['q', '', 'two']],
  ])('keeps the empty lines of %j as paragraphs', async (file, text) => {
    const { again, items, left } = await ingestTrip(singleReturns, file);
    expect(items).toEqual([['a', ...text]]);
    expect(again).toBe(file);
    expect(left).toEqual([]);
  });

  it.each(['One\\\n', 'One\\\n\\\n'])('keeps those between two items, after %j', async (text) => {
    const items = [
      { id: 'A', title: 'A', text },
      { id: 'B', title: 'B', text: 'two' },
    ];
    const { file, again, items: made } = await ingestTrip(titledReturns, items);
    expect(file).toMatch(/^# A\n\nOne\n{3,4}# B\n\ntwo$/);
    expect(again).toBe(file);
    expect(made.map(([title]) => title)).toEqual(['A', 'B']);
  });

  it.each([
    ['* b\n\n* c', 'list', 1],
    ['One\n\n> b\n>\n> c', 'quote', 3],
  ])(
    'names the place of the ones that the compile can not write, in %j',
    async (file, what, line) => {
      const { left } = await ingestTrip(singleReturns, file);
      expect(left).toEqual([
        `a.md: The empty lines inside the ${what} on line ${line} do not come in, since the compile writes none there. Turn on paragraph spacing in the format's conversion to plain text to keep them.`,
      ]);
    },
  );

  it('leaves the empty lines of any other format as they were', async () => {
    const { items } = await ingestTrip(bare, '# A\n\nOne\n\ntwo');
    expect(items).toEqual([['A', 'One', 'two']]);
  });
});

/** Titled texts with this suffix, whose links go by name. */
const suffixed = (text: string, hashesInside: boolean) => (format: Scrformat) => {
  bare(format);
  mmd(format).usePandocSyntax = false;
  layouts(format).textSection.titles = {
    suffix: { text, ...(hashesInside ? { hashesInside } : {}) },
  };
};

/** Those of `suffixed`, with the suffix in bold. */
function boldSuffix(made: Scrformat): void {
  suffixed(' (end)', false)(made);
  layouts(made).textSection.formatting = {
    override: true,
    titleSuffix: { document: field(String.raw`{\b x}`) },
  };
}

/** Links and rich text converted to Markdown. */
function converting(compile: CompileXml): void {
  LINKS(compile);
  compile.projectSettings.options.convertRichTextToMmd = { convert: true };
}

describe('an ingest of a heading with a label after its suffix', () => {
  const twins = [
    { id: 'A', title: 'Alpha', text: 'One' },
    { id: 'B', title: 'Alpha', text: `see ${linkTo('B', 'here')}` },
  ];
  const both = [
    ['Alpha', 'One'],
    ['Alpha', 'see [here][ref1]'],
  ];

  it.each([' (end)', ' (end)\nmore'])(
    'reads the title and writes the label again: %j',
    async (text) => {
      const { file, again, items, left } = await ingestTrip(suffixed(text, false), twins, LINKS);
      expect(file).toContain('# Alpha (end) [ref1]');
      expect(items).toEqual(both);
      expect(again).toBe(file);
      expect(left).toEqual([]);
    },
  );

  it('reads the title outside the hashes, and names the label, which a link alone gives', async () => {
    const { file, again, items, left } = await ingestTrip(suffixed(' (end)', true), twins, LINKS);
    expect(file).toContain('# Alpha (end) [ref1]');
    expect(items).toEqual(both);
    expect(again).toBe(file.replace('# Alpha (end) [ref1]', '# Alpha (end)'));
    expect(left).toEqual([
      'a.md: The label [ref1] of the heading "Alpha" does not come in, since the compile writes it for a document link alone. Link to its item with a document link.',
    ]);
  });

  it('reads it beside a suffix that the layout has in bold', async () => {
    const { file, again, items } = await ingestTrip(boldSuffix, twins, converting);
    expect(file).toContain('# Alpha (end) [ref1]');
    expect(again).toContain('# Alpha (end) [ref1]');
    expect(items.map(([title]) => title)).toEqual(['Alpha', 'Alpha']);
  });
});
