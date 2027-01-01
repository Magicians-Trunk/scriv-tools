import { describe, expect, it } from 'vite-plus/test';
import { compile, layouts, LINKS, linkTo, multiMarkdown } from '../../test/compile-project.ts';
import { field, STYLES } from '../../test/fixture.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import type { FixtureOptions, FixtureStyle } from '../../test/fixture.ts';
import { footnote, link, table } from '../../test/rtf-builder.ts';
import { bare, noted, roundTrip } from '../../test/round-trip.ts';
import { inParagraphStyle, inStyle } from '../../test/setting-trial.ts';
import type { LayoutPart } from './layout-styles.ts';
import { settingLabel } from './register/setting-stop.ts';
import type { Scrformat } from './scrformat.ts';
import type {
  FormatStyleModel,
  FormattingSample,
  SectionLayoutModel,
} from './scrformat-layouts.ts';

/** The ends of a paragraph in RTF. */
const PARA = '\\\n';

/** The format's styles that the parts take. */
const PART_STYLES = [
  { name: 'P', id: 'F-P', type: 'Para', prefix: '<p>', suffix: '</p>' },
  { name: 'Lines', id: 'F-LINES', type: 'Para', prefix: '[', suffix: ']', paraPrefix: '| ' },
  { name: 'C', id: 'F-C', type: 'Char', prefix: '<c>', suffix: '</c>' },
  { name: 'Gone', id: 'F-GONE', type: 'Char', deleteText: true },
  { name: 'Gone Para', id: 'F-GONEP', type: 'Para', deleteText: true },
  { name: 'Raw', id: 'F-RAW', type: 'Char', rawMarkup: true },
  { name: 'Plain', id: 'F-PLAIN', type: 'Para+Char' },
];

/** A sample in a paragraph style, by the ID of the format's style. */
const para = (id: string): FormattingSample => ({
  styleIds: [id],
  document: field(inParagraphStyle('x')),
});

/** A sample in a character style, by the ID of the format's style. */
const char = (id: string): FormattingSample => ({ styleIds: [id], document: field(inStyle('x')) });

/** Bare sections whose parts are in styles, with the override on, then changed. */
const styled =
  (
    parts: Partial<Record<LayoutPart, FormattingSample>>,
    change: (layout: SectionLayoutModel) => void = () => {},
    override = true,
  ) =>
  (format: Scrformat) => {
    bare(format);
    format.styles!.push(...PART_STYLES);
    const { textSection } = layouts(format);
    textSection.formatting = { override, ...parts };
    change(textSection);
  };

/** The compile of one item in styled parts. */
const written = (
  format: (format: Scrformat) => void,
  item: {
    title?: string;
    text?: string;
    styles?: string[];
    synopsis?: string;
    notes?: string;
  } = {},
) => compile({ items: [{ id: 'A', title: 'Alpha', text: 'One', ...item }], format });

/** The titles of a layout, with a prefix and a suffix. */
const affixed =
  (titles: SectionLayoutModel['titles'] = {}) =>
  (layout: SectionLayoutModel) =>
    void (layout.titles = { prefix: { text: 'Nr ' }, suffix: { text: ' end' }, ...titles });

/** The compile of a title with a prefix and a suffix, in styled parts. */
const decorated = (parts: Parameters<typeof styled>[0]) => written(styled(parts, affixed()));

/** The compile of a title with a mark that the conversion of rich text escapes, in styled parts. */
const escaped = (parts: Parameters<typeof styled>[0]) =>
  compile({
    items: [{ id: 'A', title: '*Alpha*', text: 'One' }],
    format: styled(parts),
    compile: ({ projectSettings: { options } }) =>
      void (options.convertRichTextToMmd = { convert: true }),
  });

/** A sample of two lines, the first in a style that writes no text. */
const two = (id: string): FormattingSample => ({
  styleIds: ['F-PLAIN', id],
  document: field(`${inParagraphStyle('a')}${PARA}${inParagraphStyle('b', 1)}`),
});

/** Has a layout write these parts beside the text, with no title. */
const include = (parts: SectionLayoutModel['include']) => (layout: SectionLayoutModel) =>
  void (layout.include = { titles: false, text: true, ...parts });

describe('a style on the parts of a title', () => {
  it('goes around each part inside the hashes, without the spaces at its ends', async () => {
    expect(await decorated({ title: char('F-C') })).toBe('# Nr <c>Alpha</c> end\n\nOne');
    expect(await decorated({ titlePrefix: char('F-C') })).toBe('# <c>Nr</c> Alpha end\n\nOne');
    expect(await decorated({ titleSuffix: char('F-C') })).toBe('# Nr Alpha <c>end</c>\n\nOne');
  });

  it('works with Override text and notes formatting off too', async () => {
    expect(await written(styled({ title: char('F-C') }, undefined, false))).toBe(
      '# <c>Alpha</c>\n\nOne',
    );
  });

  it('is written once where it goes on from one part to the next, but not past the hashes', async () => {
    const all = { titlePrefix: char('F-C'), title: char('F-C'), titleSuffix: char('F-C') };
    const tight = { suffix: { text: '!' } };
    expect(await written(styled(all, affixed(tight)))).toBe('# <c>Nr Alpha!</c>\n\nOne');
    const outside = { prefix: { text: 'Nr ', hashesInside: true }, ...tight };
    expect(await written(styled(all, affixed(outside)))).toBe('<c>Nr</c> # <c>Alpha!</c>\n\nOne');
  });

  it('deletes the parts that it says, and keeps the hashes where nothing is left', async () => {
    expect(await written(styled({ title: char('F-GONE') }, affixed()))).toBe('# Nr  end\n\nOne');
    expect(await written(styled({ titlePrefix: char('F-GONE') }, affixed()))).toBe(
      '# Alpha end\n\nOne',
    );
    expect(await written(styled({ title: char('F-GONE') }))).toBe('# \n\nOne');
    const bareLine = styled(
      { title: char('F-GONE') },
      (layout) => void (layout.titles = { mmdHashCount: 0 }),
    );
    await expect(written(bareLine)).rejects.toThrow(
      'styles that delete the whole title of section layout "Text Section"',
    );
  });

  it('goes before the hashes where a paragraph style is on the start of a heading', async () => {
    expect(await decorated({ titlePrefix: para('F-P') })).toBe('<p># Nr Alpha end\n\nOne');
    expect(await decorated({ title: para('F-P') })).toBe('# Nr Alpha end\n\nOne');
    expect(await decorated({ titleSuffix: para('F-P') })).toBe('# Nr Alpha end\n\nOne');
  });

  it('has a link to a heading that such a style starts as plain text', async () => {
    const format = multiMarkdown(styled({ titlePrefix: para('F-P') }, affixed()));
    const items = [{ id: 'A', title: 'Alpha', text: linkTo('A', 'here') }];
    expect(await compile({ items, format, compile: LINKS })).toBe('<p># Nr Alpha end\n\nhere');
  });

  it('writes nothing around a title that is not there, and none for a prefix of spaces', async () => {
    const parts = { titlePrefix: char('F-C'), title: char('F-C') };
    expect(await written(styled(parts, affixed()), { title: '' })).toBe('# <c>Nr</c>  end\n\nOne');
    const spaces = affixed({ prefix: { text: ' ' } });
    expect(await written(styled(parts, spaces))).toBe('#  <c>Alpha</c> end\n\nOne');
  });

  it('keeps a title as typed, in a style that is raw markup or in none', async () => {
    expect(await escaped({})).toBe('# *Alpha*\n\nOne');
    expect(await escaped({ title: char('F-RAW') })).toBe('# *Alpha*\n\nOne');
  });

  it('goes around the whole line where a paragraph style is on a title with no hashes', async () => {
    const all = { titlePrefix: para('F-P'), title: para('F-P'), titleSuffix: para('F-P') };
    expect(await written(styled(all, affixed({ mmdHashCount: 0 })))).toBe(
      '<p>Nr Alpha end</p>\nOne',
    );
    const lines = styled(
      { title: para('F-LINES') },
      (layout) => void (layout.titles = { mmdHashCount: 0 }),
    );
    expect(await written(lines)).toBe('[| Alpha]\nOne');
  });

  it('writes nothing in a paragraph style that has no text of its own', async () => {
    expect(await written(styled({ title: para('F-PLAIN'), text: para('F-PLAIN') }))).toBe(
      '# Alpha\n\nOne',
    );
  });

  it.each([
    ['that writes text at each line, with hashes', { titlePrefix: para('F-LINES') }, {}],
    ['on one part of the line', { title: para('F-P') }, { mmdHashCount: 0 }],
    ['of a run-in head', { title: para('F-P') }, { mmdHashCount: 0, runInHead: true }],
    [
      'of several lines with text at each',
      { titlePrefix: para('F-LINES'), title: para('F-LINES'), titleSuffix: para('F-LINES') },
      { mmdHashCount: 0, prefix: { text: 'Nr\n' } },
    ],
    [
      'that deletes the line',
      { titlePrefix: para('F-GONEP'), title: para('F-GONEP'), titleSuffix: para('F-GONEP') },
      { mmdHashCount: 0 },
    ],
  ])('stops on a paragraph style %s', async (_where, parts, titles) => {
    await expect(written(styled(parts, affixed(titles)))).rejects.toThrow(
      / on a title of section layout "Text Section"/,
    );
  });

  it('stops where a sample is in two styles of one kind, and one of them changes text', async () => {
    await expect(written(styled({ title: two('F-P') }))).rejects.toThrow(
      `${settingLabel('section-layouts/title-style')}: the style "P" on one of several lines of a layout`,
    );
    expect(await written(styled({ title: two('F-NONE') }))).toBe('# Alpha\n\nOne');
    const unlisted = { styleIds: ['F-C'], document: field(inStyle('x', 3)) };
    expect(await written(styled({ title: unlisted }))).toBe('# Alpha\n\nOne');
  });

  it('names the title in a link as its style writes it', async () => {
    const format = multiMarkdown(styled({ title: char('F-C') }));
    const items = [{ id: 'A', title: 'Alpha', text: linkTo('A', 'here') }];
    expect(await compile({ items, format, compile: LINKS })).toBe(
      '# <c>Alpha</c>\n\n[here][<c>Alpha</c>]',
    );
  });
});

describe('a style on the text of a layout', () => {
  const own = `One${PARA}Two${PARA}${inParagraphStyle('own')}${PARA}Three`;
  const styles = [STYLES.heading];

  it('goes around each stretch of paragraphs in no style of their own', async () => {
    expect(await written(styled({ text: para('F-P') }), { text: own, styles })).toBe(
      '# Alpha\n\n<p>One\nTwo</p>\n# own\n<p>Three</p>',
    );
    expect(await written(styled({ text: para('F-LINES') }), { text: own, styles })).toBe(
      '# Alpha\n\n[| One\n| Two]\n# own\n[| Three]',
    );
  });

  it('starts after a style that ends before the text of a paragraph, or in an empty one', async () => {
    const text = `<$Scr_Ps::0>own${PARA}<!$Scr_Ps::0>Two${PARA}<$Scr_Ps::0>own${PARA}<!$Scr_Ps::0>${PARA}Three`;
    expect(await written(styled({ text: para('F-P') }), { text, styles })).toBe(
      '# Alpha\n\n# own\n<p>Two</p>\n# own\n<p>\nThree</p>',
    );
  });

  it('goes around the text in no character style, where it is a character style', async () => {
    const text = `One ${inStyle('two')} three${PARA}${inStyle('all')}${PARA}<$Scr_Ps::1>own<!$Scr_Ps::1>`;
    expect(
      await written(styled({ text: char('F-C') }), {
        text,
        styles: [STYLES.codeSpan, STYLES.heading],
      }),
    ).toBe('# Alpha\n\n<c>One </c>`two`<c> three</c>\n`all`\n# own');
  });

  it('keeps a character style that goes on from one paragraph to the next', async () => {
    const text = `One <$Scr_Cs::0>two${PARA}three<!$Scr_Cs::0> four${PARA}<$Scr_Ps::1><$Scr_Cs::0>own${PARA}<!$Scr_Ps::1>five<!$Scr_Cs::0>`;
    expect(
      await written(styled({ text: char('F-C') }), {
        text,
        styles: [STYLES.codeSpan, STYLES.heading],
      }),
    ).toBe('# Alpha\n\n<c>One </c>`two`\n`three`<c> four</c>\n# `own`\n`five`');
  });

  it('goes in each cell of a table where it is a character style, and around it where it is not', async () => {
    const text = `One${PARA}${table([
      [{ text: 'a' }, { text: 'b' }],
      [{ text: inParagraphStyle('c') }, { text: 'd' }],
    ])}\\pard Two`;
    const compiled = await written(styled({ text: char('F-C') }), { text, styles });
    expect(compiled).toContain('<c>a</c>');
    expect(compiled).toContain('# c');
    const around = `One${PARA}${table([[{ text: 'a' }, { text: 'b' }]])}\\pard Two`;
    expect(await written(styled({ text: para('F-P') }), { text: around })).toMatch(
      /^# Alpha\n\n<p>One\n\n\|[^<]*\|\n\nTwo<\/p>$/,
    );
  });

  it('ends a character style before a footnote, and goes around the footnote too', async () => {
    const items = [{ id: 'A', title: 'Alpha', text: `One${footnote('note')} on` }];
    expect(await compile({ items, format: styled({ text: char('F-C') }), compile: noted })).toBe(
      '# Alpha\n\n<c>One</c>[^cf1]<c> on</c>\n\n[^cf1]: <c>note</c>',
    );
  });

  it('stops on a character style around a footnote in the inspector', async () => {
    const comment = { id: 'C1', text: 'note', footnote: true };
    const items = [{ id: 'A', title: 'Alpha', text: link('scrivcmt://C1', 'One'), comment }];
    await expect(
      compile({ items, format: styled({ text: char('F-C') }), compile: noted }),
    ).rejects.toThrow('on text that holds a footnote in the inspector');
  });
});

describe('a style on the other parts of a layout', () => {
  it('goes around the notes, the synopsis and the metadata, each line a paragraph', async () => {
    const item = { synopsis: 'gist\nmore', notes: `note${PARA}last` };
    expect(
      await written(styled({ notes: para('F-P') }, include({ notes: true, synopses: true })), item),
    ).toBe('gist\nmore\n\nOne\n\n<p>note\nlast');
    expect(
      await written(styled({ synopsis: para('F-LINES') }, include({ synopses: true })), item),
    ).toBe('[| gist\n| more\n\nOne');
    expect(
      await written(styled({ synopsis: char('F-C') }, include({ synopses: true })), item),
    ).toBe('<c>gist</c>\n<c>more</c>\n\nOne');
    const metadata = await compile({
      items: [{ id: 'A', title: 'Alpha', text: 'One' }],
      format: styled({ metadata: para('F-P') }, include({ metadata: true })),
      scrivx: (scrivx) => void (scrivx.customFields = []),
    });
    expect(metadata).toMatch(/^<p>\tCreated:.*\n[\s\S]*Label:.*\n\nOne$/);
  });

  it('leaves out a part whose text it deletes', async () => {
    const parts = { synopsis: para('F-GONEP'), metadata: para('F-GONEP') };
    expect(
      await compile({
        items: [{ id: 'A', title: 'Alpha', text: 'One', synopsis: 'gist' }],
        format: styled(parts, include({ synopses: true, metadata: true })),
        scrivx: (scrivx) => void (scrivx.customFields = []),
      }),
    ).toBe('One');
  });

  it('puts a paragraph style around the subtitles, and stops on a character style', async () => {
    const both = include({ synopses: true, notes: true });
    const subtitled = (sample: FormattingSample) => (format: Scrformat) => {
      styled({ subtitles: sample }, both)(format);
      format.formattingOptions = { includeSubtitles: true, notesBeforeText: false };
    };
    expect(await written(subtitled(para('F-P')), { synopsis: 'gist' })).toContain(
      '<p>**Synopsis**  </p>\ngist',
    );
    for (const [sample, name] of [
      [para('F-LINES'), 'Lines'],
      [char('F-C'), 'C'],
    ] as const) {
      await expect(written(subtitled(sample))).rejects.toThrow(
        `${settingLabel('section-layouts/subtitles-style')}: the style "${name}" on the subtitles of section layout "Text Section"`,
      );
    }
    expect(await written(subtitled(para('F-PLAIN')), { synopsis: 'gist' })).toContain(
      '**Synopsis**',
    );
  });
});

describe('a change to a file whose layout styles its parts', () => {
  it.each([
    ['a character style on the title', { title: char('F-C') }],
    ['a character style on each part', { titlePrefix: char('F-C'), title: char('F-C') }],
  ])('takes a title back from %s', async (_what, parts) => {
    const format = styled(parts, affixed());
    const trip = await roundTrip({ fixture: { format }, change: ['Alpha', 'Omega'] });
    expect(trip.again).toBe(trip.file);
    expect(trip.title).toBe('Omega');
  });

  it('takes a title back from a paragraph style around its line', async () => {
    const format = styled(
      { title: para('F-P') },
      (layout) => void (layout.titles = { mmdHashCount: 0 }),
    );
    const trip = await roundTrip({ fixture: { format }, change: ['Alpha', 'Omega'] });
    expect(trip.again).toBe(trip.file);
    expect(trip.title).toBe('Omega');
  });

  it.each([
    ['a paragraph style', para('F-P'), '<p>One\nTwo</p>'],
    ['a paragraph style with text at each line', para('F-LINES'), '[| One\n| Two]'],
    ['a character style', char('F-C'), '<c>One</c>\n<c>Two</c>'],
  ])('takes the text back from %s, in no style', async (_what, text, compiled) => {
    const trip = await roundTrip({
      a: { text: `One${PARA}Two` },
      fixture: { format: styled({ text }) },
      change: [compiled, compiled.replace('Two', 'Dos')],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['One', 'Dos']);
    expect(trip.styles).toEqual([undefined, undefined]);
  });

  it('keeps the style of text that is in the style of the layout too', async () => {
    const trip = await roundTrip({
      a: { text: inParagraphStyle('One'), styles: [STYLES.marked] },
      fixture: { format: styled({ text: para('F-MARKED') }) },
      change: ['One', 'Uno'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.styles).toEqual(['Marked']);
  });

  it('keeps a character style of the text beside the one of the layout', async () => {
    const trip = await roundTrip({
      a: { text: `One ${inStyle('code')}`, styles: [STYLES.codeSpan] },
      fixture: { format: styled({ text: char('F-C') }) },
      change: ['One', 'Uno'],
    });
    expect(trip.file).toContain('<c>Uno </c>`code`');
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.again).toBe(trip.file);
  });

  it('takes the synopsis back from a style', async () => {
    const format = styled({ synopsis: para('F-LINES') }, (layout) => {
      layout.include = { titles: true, text: true, synopses: true };
    });
    const trip = await roundTrip({
      a: { synopsis: 'gist\nmore' },
      fixture: { format },
      change: ['more', 'less'],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.again).toBe(trip.file);
  });
});

/** Compile settings that convert rich text to MultiMarkdown. */
const converting: NonNullable<FixtureOptions['compile']> = ({ projectSettings: { options } }) =>
  void (options.convertRichTextToMmd = { convert: true });

/** A sample in bold, italics or both, in the styles named. */
const look = (words: string, styleIds?: string[]): FormattingSample => ({
  document: field(`{${words} x}`),
  ...(styleIds ? { styleIds } : {}),
});
const BOLD = look(String.raw`\b`);

/** The compile of one item with the conversion of rich text on. */
const converted = (format: (format: Scrformat) => void, item: Partial<ItemSpec> = {}) =>
  compile({
    items: [{ id: 'A', title: 'Alpha', text: 'One', ...item }],
    format,
    compile: converting,
  });

/** A style of the format in bold, which gives the project's Code Block or Code Span style a look. */
const boldStyle = (style: Partial<FormatStyleModel>) => (format: Scrformat) => {
  bare(format);
  format.styles!.push({
    name: 'Loud',
    id: 'F-LOUD',
    type: 'Char',
    format: field(String.raw`{\b x}`),
    ...style,
  });
};

/** The Loud style of the project. */
const LOUD_STYLES: FixtureStyle[] = [{ id: 'S-LOUD', name: 'Loud', type: 'Char' }];

/** The compile of text in the project's Loud style, which the format gives this look. */
const inLoud = (style: Partial<FormatStyleModel>, text: string) =>
  compile({
    items: [{ id: 'A', title: 'Alpha', text, styles: ['S-LOUD'] }],
    format: boldStyle(style),
    styles: LOUD_STYLES,
    compile: converting,
  });

describe('bold and italics of a layout', () => {
  it('write nothing on a title, the text, the synopsis and the notes, but keep the look of the text', async () => {
    const parts = {
      titlePrefix: BOLD,
      title: BOLD,
      titleSuffix: BOLD,
      text: BOLD,
      synopsis: look(String.raw`\i`),
      notes: BOLD,
    };
    const format = styled(parts, (layout) => {
      affixed()(layout);
      layout.include = { titles: true, text: true, synopses: true, notes: true };
    });
    const item = { text: String.raw`One {\i two}`, synopsis: 'gist', notes: 'note' };
    expect(await converted(format, item)).toBe('# Nr Alpha end\n\ngist\n\nOne *two*\n\nnote');
  });

  it('write nothing in a character style that a layout gives, plain or raw', async () => {
    for (const id of ['F-PLAIN', 'F-RAW']) {
      const sample = { styleIds: [id], document: field(inStyle(String.raw`{\b x}`)) };
      expect(await converted(styled({ text: sample, title: sample }))).toBe('# Alpha\n\nOne');
    }
  });
});

describe('bold and italics of a style', () => {
  it('go around the text in the style, a character or a paragraph style', async () => {
    expect(await inLoud({}, `One ${inStyle('two')}`)).toBe('# Alpha\n\nOne **two**');
    expect(await inLoud({ type: 'Para+Char' }, inParagraphStyle('One'))).toBe('# Alpha\n\n**One**');
  });

  it('write nothing for a style of paragraphs alone, or for one that is raw markup', async () => {
    expect(await inLoud({ type: 'Para' }, inParagraphStyle('One'))).toBe('# Alpha\n\nOne');
    expect(await inLoud({ rawMarkup: true }, inStyle('One'))).toBe('# Alpha\n\nOne');
  });
});

describe('a change to a file whose layout or style gives text a look', () => {
  it('comes back as the item holds it, with no look of its own', async () => {
    const format = styled({ title: BOLD, text: BOLD });
    for (const change of [
      ['Alpha', 'Omega'],
      ['One', 'Uno'],
    ] as const) {
      const trip = await roundTrip({ fixture: { format, compile: converting }, change });
      expect(trip.reasons).toEqual([undefined]);
      expect(trip.again).toBe(trip.file);
    }
  });

  it('comes back beside a style that gives its text a look, and says why not inside it', async () => {
    const a = { text: `One ${inStyle('two')}`, styles: ['S-LOUD'] };
    const fixture = { format: boldStyle({}), styles: LOUD_STYLES, compile: converting };
    const beside = await roundTrip({ a, fixture, change: ['One', 'Uno'] });
    expect(beside.reasons).toEqual([undefined]);
    expect(beside.again).toBe(beside.file);
    const inside = await roundTrip({ a, fixture, change: ['two', 'dos'] });
    expect(inside.reasons[0]).toContain('style-unmarked');
    expect(inside.text).toEqual(['One two']);
  });
});

/** A prefix and a late suffix with bold and italics. */
function lookedAffixes(layout: SectionLayoutModel) {
  layout.include = { text: true };
  layout.prefix = {
    document: field(
      String.raw`Of {\b <$title>:} {\i\b  }and {\b\i all }${PARA}{\b two}{\b  lines\uc0\u8232 }${PARA}`,
    ),
  };
  layout.suffix = { document: field(String.raw`${PARA}{\i late}`), afterSubdocs: true };
}

describe('bold and italics in a section prefix or suffix', () => {
  it('write nothing, with the conversion on or off', async () => {
    const plain = 'Of Alpha:  and all \ntwo lines\u2028\nOne\nlate';
    expect(await converted(styled({}, lookedAffixes))).toBe(plain);
    expect(await written(styled({}, lookedAffixes))).toBe(plain);
  });
});
