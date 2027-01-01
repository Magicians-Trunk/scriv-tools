import type { Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { describe, expect, it } from 'vite-plus/test';
import { compileProject, layouts, linkTo } from '../../test/compile-project.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { field, fixtureProject, STYLES } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { annotation, link, PARA, preserved } from '../../test/rtf-builder.ts';
import { bare, roundTrip } from '../../test/round-trip.ts';
import { inStyle } from '../../test/setting-trial.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';
import type { FormattingSample, SectionLayoutModel } from './scrformat-layouts.ts';

/** A sample in bold. */
const BOLD: FormattingSample = { document: field(String.raw`{\b x}`) };

/** A sample in the format's code span style, in bold. */
const CODE_BOLD: FormattingSample = {
  styleIds: ['F-CODESPAN'],
  document: field(inStyle(String.raw`{\b x}`)),
};

/** A sample in that style with no look of its own. */
const CODE: FormattingSample = { styleIds: ['F-CODESPAN'], document: field(inStyle('x')) };

/** Compile settings that convert rich text, links and Preserve Formatting, and keep annotations. */
const converting =
  (escape = true) =>
  ({ projectSettings: { options } }: CompileXml) => {
    options.convertRichTextToMmd = { convert: true, ...(escape ? {} : { doNotEscape: true }) };
    options.convertLinksToMmd = true;
    options.treatPreservedAsRaw = true;
    options.removeAnnotations = false;
  };

/** Bare sections whose layout formats its parts with these samples, then changes. */
const formatted =
  (
    parts: SectionLayoutModel['formatting'],
    change: (layout: SectionLayoutModel) => void = () => {},
  ) =>
  (format: Scrformat) => {
    bare(format);
    const { textSection } = layouts(format);
    textSection.formatting = { override: true, ...parts };
    change(textSection);
  };

/** The compile of items, and the IDs of the settings that it warns of. */
async function compiled(options: Partial<FixtureOptions> & { items: ItemSpec[] }) {
  const warnings: string[] = [];
  const text = await compileProject(await fixtureProject(options), {
    onWarning: (warning) => void warnings.push(warning.setting?.id ?? warning.message),
  });
  return { text, warnings };
}

/** The compile of one item, in a format that the change gives. */
const one = (format: (format: Scrformat) => void, item: Partial<ItemSpec> = {}, escape = true) =>
  compiled({
    items: [{ id: 'A', title: 'Alpha', text: 'One', ...item }],
    format,
    compile: converting(escape),
  });

/** The text of a node, as a reader sees it. */
function textOf(node: Nodes): string {
  const own = 'value' in node ? node.value : '';
  return own + ('children' in node ? node.children.map((child) => textOf(child)).join('') : '');
}

/** Each node of `type` that a CommonMark reader reads in Markdown, by its text. */
function read(markdown: string, type: string): string[] {
  const found: string[] = [];
  const visit = (node: Nodes) => {
    if (node.type === type) {
      found.push(textOf(node));
    }
    if ('children' in node) {
      node.children.forEach(visit);
    }
  };
  visit(fromMarkdown(markdown));
  return found;
}

/** An embedded picture with a file name. */
const PICTURE = String.raw`{\*\shppict{\pict {\*\nisusfilename shot_1}\picw1\pich1\jpegblip ffd8}}`;

describe('bold that a layout gives text with links, images, comments and raw text', () => {
  const kept = `See ${link('https://e.example/a_b', 'words')} ${PICTURE} ${annotation('a note')}`;
  const text = `${kept} ${preserved('<i>raw</i>')} end`;

  it('writes no marks, and leaves each of them as it is', async () => {
    const plain = await one(formatted({}), { text });
    expect(await one(formatted({ text: BOLD }), { text })).toEqual(plain);
    expect(read(plain.text, 'link')).toEqual(['words']);
    expect(read(plain.text, 'strong')).toEqual([]);
  });

  it('keeps the link in the project, after a change to another word', async () => {
    // Inline Preserve Formatting with raw markup has no way back.
    const trip = await roundTrip({
      a: { text: `${kept} end` },
      fixture: { format: formatted({ text: BOLD }), compile: converting() },
      change: ['See', 'Look'],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.again).toBe(trip.file);
    expect(trip.again).toContain('(https://e.example/a_b)');
    expect(trip.looks[0]).toContain('Look');
    expect(trip.looks[0]).not.toContain('**Look');
  });
});

describe('the text that comes back from a layout in bold', () => {
  it.each([
    ['a word beside its own bold', 'three', 'drei', 'One **two** drei'],
    ['a word in its own bold', 'two', 'zwei', 'One **zwei** three'],
  ])('keeps the formats that the item holds, for %s', async (_what, was, now, looks) => {
    const trip = await roundTrip({
      a: { text: String.raw`One {\b two} three` },
      fixture: { format: formatted({ text: BOLD }), compile: converting() },
      change: [was, now],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.looks).toEqual([looks]);
    expect(trip.again).toBe(trip.file);
  });

  it('keeps each paragraph as the item holds it, and text in a style of its own', async () => {
    const trip = await roundTrip({
      a: {
        text: String.raw`One {\b two}${PARA}${inStyle('code')} three`,
        styles: [STYLES.codeSpan],
      },
      fixture: { format: formatted({ text: BOLD }), compile: converting() },
      change: ['three', 'drei'],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.looks).toEqual(['One **two**', 'code drei']);
  });

  it('keeps the formats of a change across two paragraphs', async () => {
    const trip = await roundTrip({
      a: {
        text: String.raw`One {\b two}${PARA}${inStyle('code')} three`,
        styles: [STYLES.codeSpan],
      },
      fixture: { format: formatted({ text: BOLD }), compile: converting() },
      change: ['two**\n\n`code` three', 'zwei**\n\n`code` drei'],
    });
    expect(trip.reasons).toEqual([undefined, undefined]);
    expect(trip.looks).toEqual(['One **zwei**', 'code drei']);
  });

  it('takes no look from an italic layout, and keeps the bold and italics of the item', async () => {
    const trip = await roundTrip({
      a: { text: String.raw`One {\b two} {\i three} four` },
      fixture: {
        format: formatted({ text: { document: field(String.raw`{\i x}`) } }),
        compile: converting(),
      },
      change: ['four', 'four five'],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.looks).toEqual(['One **two** three four five']);
    expect(trip.again).toBe(trip.file);
  });

  it('keeps the notes as the item holds them', async () => {
    const trip = await roundTrip({
      a: { notes: `note${PARA}here` },
      fixture: {
        format: formatted({ notes: BOLD }, (layout) => {
          layout.include = { titles: true, text: true, notes: true };
        }),
        compile: converting(),
      },
      change: ['here', 'there'],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.again).toBe(trip.file);
    expect(trip.notes).toEqual(['note', 'there']);
  });
});

/** Titles with a prefix and a suffix in bold, whose links update as the format's choices say. */
const linked = (update: Scrformat['titleLinks']) => (format: Scrformat) => {
  formatted({ titlePrefix: BOLD, title: BOLD }, (layout) => {
    layout.titles = { prefix: { text: 'Chapter 2: ' }, suffix: { text: ' (end)' } };
  })(format);
  format.titleLinks = update;
};

describe('a title link to a heading in bold', () => {
  const items: ItemSpec[] = [
    { id: 'A', title: 'Alpha', text: 'One' },
    {
      id: 'B',
      title: 'Beta',
      text: String.raw`See {\field{\*\fldinst{HYPERLINK "scrivlnk://A"}}{\fldrslt Alpha}}`,
    },
  ];

  it.each([
    ['with its prefix and suffix', { update: true }],
    ['without its suffix', { update: true, excludeSuffix: true }],
    ['of its prefix alone', { update: true, prefixOnly: true }],
  ])('has text with no marks, %s', async (_what, update) => {
    const links = { updateLinksWithPrefixAndSuffix: update };
    const { text } = await compiled({ items, format: linked(links), compile: converting() });
    const [, written] = /See (\[[^\n]*)/.exec(text)!;
    expect(written).not.toContain('*');
    expect(read(text, 'heading')).toContain('Chapter 2: Alpha (end)');
    expect(read(text, 'strong')).toEqual([]);
  });
});

it('gives a document link the words of its text, with the marks of a style on one of them', async () => {
  const { text, warnings } = await compiled({
    items: [
      { id: 'A', title: 'Alpha', text: 'One' },
      {
        id: 'B',
        title: 'Beta',
        text: `See ${linkTo('A', `a ${inStyle('big')} page`)} now`,
        styles: ['S-LOUD'],
      },
    ],
    styles: [{ name: 'Loud', id: 'S-LOUD', type: 'Char' }],
    format: (format) => {
      bare(format);
      format.styles!.push({ name: 'Loud', id: 'F-LOUD', type: 'Char', format: BOLD.document });
    },
    compile: converting(),
  });
  expect(text).toContain('See [a **big** page](#alpha) now');
  expect(warnings).toEqual([]);
});

/** Bare sections whose titles the layout formats with these samples. */
const titled = (
  parts: SectionLayoutModel['formatting'],
  titles: SectionLayoutModel['titles'] = {},
) => formatted(parts, (layout) => void (layout.titles = titles));

describe('bold that a layout gives a title, a prefix or a synopsis', () => {
  it.each([
    ['a title with spaces at its ends', { title: BOLD }, {}, { title: ' Alpha ' }],
    ['a title with marks of its own', { title: BOLD }, {}, { title: '**Al' }],
    ['a title prefix', { titlePrefix: BOLD }, { prefix: { text: '1.1:' } }, {}],
    ['a title in a code span', { title: CODE_BOLD }, {}, {}, { title: CODE }],
  ])(
    'writes no marks and no warning on %s',
    async (_what, parts, titles, item, plain?: SectionLayoutModel['formatting']) => {
      const { text, warnings } = await one(titled(parts, titles), item);
      expect({ text, warnings }).toEqual(await one(titled(plain, titles), item));
      expect(read(text, 'strong')).toEqual([]);
      expect(warnings).toEqual([]);
    },
  );

  it('writes none on typed Markdown, with escapes off', async () => {
    const format = formatted({ text: BOLD, synopsis: BOLD }, (layout) => {
      layout.include = { titles: true, text: true, synopses: true };
      layout.prefix = {
        document: field(String.raw`{\b - first}${PARA}{\b | a | b |}${PARA}{\b |---|---|}${PARA}`),
      };
    });
    const text = ['# Head', '- item', '> q'].join(PARA);
    const written = await one(format, { text, synopsis: '# Gist' }, false);
    expect(written.text).toBe(
      '- first\n| a | b |\n|---|---|\n# Alpha\n\n# Gist\n\n# Head\n\n- item\n\n> q',
    );
    expect(written.warnings).toEqual([]);
  });
});
