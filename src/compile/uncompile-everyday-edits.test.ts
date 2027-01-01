import { describe, expect, it } from 'vite-plus/test';
import { layouts } from '../../test/compile-project.ts';
import { bare, metadataOf, roundTrip, withMetadata } from '../../test/round-trip.ts';
import type { Trip } from '../../test/round-trip.ts';
import { field } from '../../test/fixture.ts';
import { PARA, table } from '../../test/rtf-builder.ts';
import type { CompileXml, MetadataValue } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';

/** Compile settings that convert rich text to Markdown, and escape Markdown's marks in it. */
const converted = (settings: CompileXml) =>
  void (settings.projectSettings.options.convertRichTextToMmd = { convert: true });

/** Compile settings that convert rich text to Markdown, and write the text's own marks as typed. */
const unescaped = (settings: CompileXml) =>
  void (settings.projectSettings.options.convertRichTextToMmd = {
    convert: true,
    doNotEscape: true,
  });

/** Compile settings that write the text as it is, with no conversion of rich text. */
const asTyped = (settings: CompileXml) =>
  void (settings.projectSettings.options.convertRichTextToMmd = { convert: false });

/** Bare sections that keep curly quotes. */
function curly(format: Scrformat) {
  bare(format);
  format.transformations!.removeSmartPunctuation = false;
}

/** Sections of text alone, with no titles. */
function untitled(format: Scrformat) {
  bare(format);
  layouts(format).textSection.include = { text: true };
}

/** Sections of text alone, after front matter that the layout writes with each one's title. */
function layoutFront(format: Scrformat) {
  untitled(format);
  layouts(format).textSection.prefix = { document: field('---\\\ntitle: <$title>\\\n---\\\n\\\n') };
}

/** A new paragraph after item A's. */
const newParagraph = (text: string): Trip['change'] => ['One', `One\n\n${text}`];

/**
 * A round trip that compiles again to the edited file, byte for byte, and keeps item B and the
 * binder as they were.
 */
async function comesBack(trip: Trip) {
  const back = await roundTrip(trip);
  expect(back.again).toBe(back.file);
  expect(back.reasons.flat().filter(Boolean)).toEqual([]);
  expect(back.beta).toEqual(['Bee text']);
  expect(back.titles).toEqual(['Alpha', 'Beta']);
  return back;
}

describe('a new paragraph', () => {
  it('keeps an escape as typed, where the compile writes no escapes of its own', async () => {
    const back = await comesBack({
      fixture: { compile: unescaped },
      change: newParagraph(String.raw`A \[link\] here`),
    });
    expect(back.text).toEqual(['One', String.raw`A \[link\] here`]);
  });

  it.each([
    ['all marks', converted],
    ['a star and an underscore', unescaped],
  ])('takes the escape off, where the compile escapes %s again', async (_, compile) => {
    const back = await comesBack({
      fixture: { compile },
      change: newParagraph(String.raw`A \*star\* here`),
    });
    expect(back.text).toEqual(['One', 'A *star* here']);
  });

  it.each([
    ['a backslash', 'first\\\nsecond', 'first\\'],
    ['two spaces', 'first  \nsecond', 'first  '],
  ])(
    'keeps a hard break of %s as typed, each line a paragraph, where the compile writes the text as it is',
    async (_, text, line) => {
      const back = await comesBack({ fixture: { compile: asTyped }, change: newParagraph(text) });
      expect(back.text).toEqual(['One', '', line, 'second']);
    },
  );

  it.each([
    ["basic.scriv's settings, with no conversion of rich text", {}],
    ['settings with Escape special characters off', { compile: unescaped }],
  ])('keeps a character reference as typed, with %s', async (_, fixture) => {
    for (const text of ['Fish &amp; chips.', '&copy; Fish']) {
      const back = await comesBack({ fixture, change: newParagraph(text) });
      expect(back.text.filter(Boolean)).toEqual(['One', text]);
    }
  });

  it('brings a hard break back with Escape special characters off, where it compiles as typed', async () => {
    const back = await comesBack({
      fixture: { compile: unescaped },
      change: newParagraph('first\\\nsecond'),
    });
    expect(back.text).toEqual(['One', 'first\\\nsecond']);
  });

  it('keeps curly quotes where the format keeps them', async () => {
    const back = await comesBack({
      fixture: { format: curly, compile: converted },
      change: newParagraph('He said \u201Chi\u201D'),
    });
    expect(back.text).toEqual(['One', 'He said \u201Chi\u201D']);
  });

  it('refuses curly quotes where the format makes them plain, and names the option', async () => {
    const back = await roundTrip({
      fixture: { compile: converted },
      change: newParagraph('He said \u201Chi\u201D'),
    });
    expect(back.text).toEqual(['One']);
    expect(back.reasons[0]).toContain('smart-punctuation');
  });
});

describe('a table', () => {
  const grid = table([
    [{ text: 'h1' }, { text: 'h2' }],
    [{ text: 'a1' }, { text: 'a2' }],
  ]);

  it('takes a new row as a row of the item', async () => {
    const back = await comesBack({
      a: { text: `Intro${PARA}${grid}\\pard after` },
      fixture: { compile: converted },
      change: ['| a1 | a2 |', '| a1 | a2 |\n| b1 | b2 |'],
    });
    expect(back.text).toEqual(['Intro', 'h1', 'h2', 'a1', 'a2', 'b1', 'b2', 'after']);
  });
});

describe('a look', () => {
  it('takes italics in the place of bold', async () => {
    const back = await comesBack({
      a: { text: 'x {\\b Bee} y' },
      fixture: { compile: converted },
      change: ['**Bee**', '*Bee*'],
    });
    expect(back.marks).toEqual(['x _Bee_ y']);
  });
});

describe('a block', () => {
  const three = { text: ['p1', '', 'p2', '', 'p3'].join(PARA) };

  it('moves in its file', async () => {
    const back = await comesBack({
      a: three,
      fixture: { compile: converted },
      change: ['p1\n\np2', 'p2\n\np1'],
    });
    expect(back.text.filter(Boolean)).toEqual(['p2', 'p1', 'p3']);
  });

  it('goes from its file', async () => {
    const back = await comesBack({
      a: three,
      fixture: { compile: converted },
      change: ['p1\n\np2\n\n', 'p1\n\n'],
    });
    expect(back.text.filter(Boolean)).toEqual(['p1', 'p3']);
  });
});

describe('a heading and the text under it that change together', () => {
  const change: Trip['change'] = ['# Beta\n\nBee text', '# Bravo\n\nBravo text'];
  const kid = { id: 'K', title: 'Kid', text: 'Kid text' };
  const withTrash = { topLevel: [{ id: 'TRASH', title: 'Trash', type: 'TrashFolder' as const }] };

  it('wait for the person to pick a fix', async () => {
    const back = await roundTrip({ change });
    expect(back.reasons).toEqual([['renamed-or-new'], ['renamed-or-new']]);
    expect(back.titles).toEqual(['Alpha', 'Beta']);
  });

  it('rename the item, with the new text, where the person picks that fix', async () => {
    const back = await roundTrip({
      b: { children: [kid] },
      change,
      fixes: new Map([[0, 'rename']]),
    });
    expect(back.again).toBe(back.file);
    expect(back.tree).toEqual([
      ['Alpha', []],
      ['Bravo', ['Kid']],
    ]);
    expect(back.beta).toEqual(['Bravo text']);
    expect(back.trashed).toEqual([]);
  });

  it('give a new document in the place of the item, which goes to the Trash, where the person picks that fix', async () => {
    const back = await roundTrip({
      b: { children: [kid] },
      fixture: withTrash,
      change,
      fixes: new Map([[0, 'replace']]),
    });
    expect(back.again).toBe(back.file);
    expect(back.tree).toEqual([
      ['Alpha', []],
      ['Bravo', ['Kid']],
    ]);
    expect(back.trashed).toEqual(['Beta']);
    expect(back.beta).toEqual(['Bee text']);
    expect(back.text).toEqual(['One']);
  });
  it('put a new document after the item after the new document in its place instead', async () => {
    const back = await roundTrip({
      fixture: withTrash,
      change: ['# Beta\n\nBee text', '# Bravo\n\nBravo text\n\n# Gamma\n\nGee text'],
      fixes: new Map([[0, 'replace']]),
    });
    expect(back.again).toBe(back.file);
    expect(back.titles).toEqual(['Alpha', 'Bravo', 'Gamma']);
    expect(back.trashed).toEqual(['Beta']);
  });
});

describe('front matter', () => {
  const rows: MetadataValue[] = [
    { key: 'Title', value: 'A cat' },
    { key: 'Lang', value: 'en' },
  ];

  it("that is new comes back as the rows of the Metadata tab, where the format writes the project's", async () => {
    const back = await comesBack({
      fixture: { format: withMetadata, compile: metadataOf() },
      change: [/^/, () => '---\ntitle: A dog  \nlang: de\n---\n\n'],
    });
    expect(back.metadata).toEqual([
      { key: 'title', value: 'A dog' },
      { key: 'lang', value: 'de' },
    ]);
    expect(back.text).toEqual(['One']);
  });

  it('that goes whole takes each row of the Metadata tab out', async () => {
    const back = await comesBack({
      fixture: { format: withMetadata, compile: metadataOf(...rows) },
      change: [/^---[^]*?---\n\n/, () => ''],
    });
    expect(back.metadata).toEqual([]);
  });

  it('that a layout writes is no block that came, and a change beside it maps back', async () => {
    const back = await comesBack({
      fixture: { format: layoutFront, compile: asTyped },
      change: ['One', 'One more'],
    });
    expect(back.file).toMatch(/^---\ntitle: Alpha\n---\n/);
    expect(back.text).toEqual(['One more']);
  });

  it("that is new comes back as lines of the item's text, where that text starts the file", async () => {
    const back = await roundTrip({
      alone: true,
      fixture: { format: untitled, compile: asTyped },
      change: [/^/, () => '---\ntitle: New\n---\n\n'],
    });
    expect(back.again).toBe(back.file);
    expect(back.text).toEqual(['---', 'title: New', '---', '', 'One']);
  });

  it("that goes whole takes its lines out of the item's text", async () => {
    const back = await roundTrip({
      alone: true,
      a: { text: ['---', 'title: Old', '---', '', 'One'].join(PARA) },
      fixture: { format: untitled, compile: asTyped },
      change: [/^---[^]*?---\n\n/, () => ''],
    });
    expect(back.again).toBe(back.file);
    expect(back.text).toEqual(['One']);
  });
});
