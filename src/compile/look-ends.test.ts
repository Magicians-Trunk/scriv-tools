/** Bold and italics around what a style writes at the ends of its text. */
import { describe, expect, it } from 'vite-plus/test';
import { compileProject, layouts } from '../../test/compile-project.ts';
import type { ItemSpec } from '../../test/binder-items.ts';
import { field, fixtureProject, STYLES } from '../../test/fixture.ts';
import type { FixtureStyle } from '../../test/fixture.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { bare, roundTrip } from '../../test/round-trip.ts';
import { BULLET, LIST, listItem, PARA } from '../../test/rtf-builder.ts';
import { inParagraphStyle, inStyle, PICTURE } from '../../test/setting-trial.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Scrformat } from './scrformat.ts';
import type { FormatStyleModel, SectionLayoutModel } from './scrformat-layouts.ts';

const BOLD = field(String.raw`{\b x}`);

function converting({ projectSettings: { options } }: CompileXml) {
  options.convertRichTextToMmd = { convert: true, doNotEscape: true };
}

/** A character style in bold, with a prefix and a suffix. */
const LOUD: Partial<FormatStyleModel> = { type: 'Char', prefix: '[', suffix: ']', format: BOLD };

/** Bare sections, in a format with this style in place of its own of the name. */
const withStyle =
  (
    name: string,
    style: Partial<FormatStyleModel>,
    change: (layout: SectionLayoutModel) => void = () => {},
  ) =>
  (format: Scrformat) => {
    bare(format);
    format.styles = [
      ...format.styles!.filter((held) => held.name !== name),
      { name, id: `F-${name}`, type: 'Para+Char', ...style },
    ];
    change(layouts(format).textSection);
  };

/** The compile of one item's text, with the settings that it warns of. */
async function compiled(format: (format: Scrformat) => void, item: Partial<ItemSpec>) {
  const warnings: string[] = [];
  const project = await fixtureProject({
    items: [{ id: 'A', title: 'Alpha', text: 'One', ...item }],
    styles: [{ name: 'Loud', id: 'S-LOUD', type: 'Char' }],
    format,
    compile: converting,
  });
  const text = await compileProject(project, {
    onWarning: (warning) => void warnings.push(warning.setting?.id ?? warning.message),
  });
  return { text: text.replace('# Alpha\n\n', ''), warnings };
}

const loudText = (text: string) => ({ text, styles: ['S-LOUD'] });
const marked = (text: string) => ({ text, styles: [STYLES.marked] });

describe('a character style in bold with a prefix and a suffix', () => {
  it.each([
    ['takes both into its marks', `a ${inStyle('loud')} b`, 'a **[loud]** b'],
    ['keeps the spaces of its text inside', `a ${inStyle('so loud ')} b`, 'a **[so loud ]** b'],
    ['writes one pair around its own bold', inStyle(String.raw`{\b loud}`), '**[loud]**'],
  ])('%s', async (_what, text, written) => {
    const result = await compiled(withStyle('Loud', LOUD), loudText(text));
    expect(result.text).toBe(written);
  });

  it('writes the spaces at the ends of its prefix and suffix outside the marks', async () => {
    const style = { ...LOUD, prefix: ' <', suffix: '> ' };
    const { text } = await compiled(withStyle('Loud', style), loudText(`a${inStyle('loud')}b`));
    expect(text).toBe('a **<loud>** b');
  });

  it('writes the marks on its text alone where Markdown would not read them around both, and warns', async () => {
    const { text, warnings } = await compiled(
      withStyle('Loud', LOUD),
      loudText(`a${inStyle('loud')}b`),
    );
    expect(text).toBe('a[**loud**]b');
    expect(warnings).toEqual(['styles/look-unplaced']);
  });

  it('writes no marks where a reader reads none around the text either, and warns', async () => {
    const { text, warnings } = await compiled(
      withStyle('Loud', { ...LOUD, prefix: '' }),
      loudText(`a${inStyle('(loud)')}b`),
    );
    expect(text).toBe('a(loud)]b');
    expect(warnings).toEqual(['styles/look-unplaced']);
  });

  it('writes marks on the line of its text where its prefix ends the line before', async () => {
    const { text, warnings } = await compiled(
      withStyle('Loud', { ...LOUD, prefix: '[\n' }),
      loudText(`a${inStyle('loud')} b`),
    );
    expect(text).toBe('a[\n**loud]** b');
    expect(warnings).toEqual(['styles/look-unplaced']);
  });

  it('writes its marks inside a link that the text types', async () => {
    const { text } = await compiled(
      withStyle('Loud', LOUD),
      loudText(`[so ${inStyle('loud')} b](u)`),
    );
    expect(text).toBe('[so **[loud]** b](u)');
  });

  it('keeps the marks on the text where a reader reads none around its prefix, and warns', async () => {
    const { text, warnings } = await compiled(
      withStyle('Loud', { ...LOUD, suffix: '' }),
      loudText(`a${inStyle(' loud')} b`),
    );
    expect(text).toBe('a[ **loud** b');
    expect(warnings).toEqual(['styles/look-unplaced']);
  });

  it.each([
    ['raw markup', { rawMarkup: true }],
    ['a paragraph style only', { type: 'Para' }],
  ])('writes none for %s', async (_what, change) => {
    const { text, warnings } = await compiled(
      withStyle('Loud', { ...LOUD, ...change }),
      loudText(`a ${inStyle('loud')} b`),
    );
    expect(text).toBe('a [loud] b');
    expect(warnings).toEqual([]);
  });
});

describe('a paragraph style in bold with a prefix and a suffix', () => {
  const style = { prefix: '[', suffix: ']', format: BOLD };

  it('puts marks on each line, with the prefix and the suffix in them', async () => {
    const text = `${inParagraphStyle(`one${PARA}two`)}${PARA}so`;
    const { text: written } = await compiled(withStyle('Marked', style), marked(text));
    expect(written).toBe('**[one**\n\n**two]**\n\nso');
  });

  it('takes in the paragraph prefix and suffix', async () => {
    const ends = { ...style, paraPrefix: '<', paraSuffix: '>' };
    const { text } = await compiled(withStyle('Marked', ends), marked(inParagraphStyle('one')));
    expect(text).toBe('**[<one>]**');
  });

  it('keeps the marks after the hashes of its prefix', async () => {
    const heading = { prefix: '## ', suffix: ' ##', format: BOLD };
    const { text } = await compiled(withStyle('Marked', heading), marked(inParagraphStyle('one')));
    expect(text).toBe('## **one** ##');
  });

  it('takes the suffix of a list item in', async () => {
    const list = `${LIST}${listItem(1, 0, BULLET, 'item<!$Scr_Ps::0>')}`;
    const { text } = await compiled(
      withStyle('Marked', { suffix: '!', format: BOLD }),
      marked(`<$Scr_Ps::0>one${PARA}${list}`),
    );
    expect(text).toBe('**one**\n\n* **item!**\n');
  });
});

/** A layout whose parts are in the style Loud, bold in their samples. */
const inLoud = (
  parts: readonly (keyof NonNullable<SectionLayoutModel['formatting']>)[],
  style: Partial<FormatStyleModel>,
  titles: SectionLayoutModel['titles'] = {},
) =>
  withStyle('Loud', style, (layout) => {
    const sample = { styleIds: ['F-Loud'], document: field(inStyle(String.raw`{\b x}`)) };
    layout.formatting = {
      override: true,
      ...Object.fromEntries(parts.map((part) => [part, sample])),
    };
    layout.titles = titles;
    layout.include = { titles: true, synopses: true, text: true };
  });

describe('a part of a layout in bold and in a style with a prefix and a suffix, with no marks', () => {
  it.each([
    ['the title', ['title'], '# [Alpha]\n\nGist\n\nOne'],
    ['the synopsis', ['synopsis'], '# Alpha\n\n[Gist]\n\nOne'],
    ['the text', ['text'], '# Alpha\n\nGist\n\n[One]'],
  ] as const)('writes the ends of the style alone around %s', async (_what, parts, written) => {
    const project = await fixtureProject({
      items: [{ id: 'A', title: 'Alpha', text: 'One', synopsis: 'Gist' }],
      format: inLoud(parts, { ...LOUD, format: undefined }),
      compile: converting,
    });
    const warnings: string[] = [];
    const text = await compileProject(project, {
      onWarning: ({ message }) => void warnings.push(message),
    });
    expect(text).toBe(written);
    expect(warnings).toEqual([]);
  });

  it('writes them once around a title and its prefix in one style', async () => {
    const parts = ['title', 'titlePrefix', 'titleSuffix'] as const;
    const titles = { prefix: { text: 'Nr ' }, suffix: { text: ' end' } };
    const { text } = await compiled(inLoud(parts, LOUD, titles), {});
    expect(text).toBe('# [Nr Alpha] [end]\n\nOne');
  });

  it('writes them around what a paragraph style writes on a title with no hashes', async () => {
    const format = inLoud([], { ...LOUD, type: 'Para+Char' }, { mmdHashCount: 0 });
    const { text } = await compiled((each) => {
      format(each);
      const { formatting } = layouts(each).textSection;
      formatting!.title = {
        styleIds: ['F-Loud'],
        document: field(inParagraphStyle(String.raw`{\b x}`)),
      };
    }, {});
    expect(text).toBe('[Alpha]\nOne');
  });
});

describe('text that comes back from marks around a prefix and a suffix', () => {
  const styles: FixtureStyle[] = [{ name: 'Loud', id: 'S-LOUD', type: 'Char' }];
  const trip = (text: Partial<ItemSpec>, format: (format: Scrformat) => void, change: string[]) =>
    roundTrip({
      a: text,
      fixture: { styles, format, compile: converting },
      change: [change[0]!, change[1]!],
    });

  it.each([
    ['in a character style', loudText(`a ${inStyle('loud')} b`), 'Loud', LOUD, 'a soft b'],
    [
      'in its own italics too',
      loudText(`a ${inStyle(String.raw`{\i loud}`)} b`),
      'Loud',
      { ...LOUD, format: field(String.raw`{\i x}`) },
      'a _soft_ b',
    ],
    [
      'with bold of its own on another word',
      loudText(`a ${inStyle(String.raw`loud {\b more}`)} b`),
      'Loud',
      LOUD,
      'a soft **more** b',
    ],
    [
      'beside a picture',
      { text: `${inParagraphStyle(`loud ${PICTURE} end`)}${PARA}so`, styles: [STYLES.marked] },
      'Marked',
      { prefix: '[', suffix: ']', format: BOLD },
      'soft  end',
    ],
    [
      'in a paragraph style',
      { text: `${inParagraphStyle('loud')}${PARA}so`, styles: [STYLES.marked] },
      'Marked',
      { prefix: '[', suffix: ']', format: BOLD },
      'soft',
    ],
    [
      'in two paragraphs of a style that writes a quote',
      { text: `${inParagraphStyle(`loud${PARA}and more`)}${PARA}so`, styles: [STYLES.marked] },
      'Marked',
      { prefix: '> ', format: BOLD },
      'soft',
    ],
  ])('keeps the look of the item, %s', async (_what, item, name, style, look) => {
    const back = await trip(item, withStyle(name, style), ['loud', 'soft']);
    expect(back.reasons).toEqual([undefined]);
    expect(back.marks[0]).toBe(look);
    expect(back.again).toBe(back.file);
  });

  it.each([
    ['a prefix on a line of its own', { prefix: '[\n', suffix: '\n]' }],
    ['a prefix and suffix that start and end HTML', { prefix: '<div>\n', suffix: '\n</div>' }],
    ['a prefix that hides its text from a reader', { prefix: '<!-- ', suffix: ' -->' }],
  ])('keeps the paragraph style, with %s', async (_what, ends) => {
    const item = { text: `${inParagraphStyle('loud')}${PARA}so`, styles: [STYLES.marked] };
    const back = await trip(item, withStyle('Marked', { ...ends, format: BOLD }), ['loud', 'soft']);
    expect(back.reasons).toEqual([undefined]);
    expect(back.marks).toEqual(['soft', 'so']);
    expect(back.styles[0]).toBe('Marked');
    expect(back.again).toBe(back.file);
  });

  it('keeps a heading in the style whose bold sets it apart from another with the same hashes', async () => {
    const heading = { prefix: '# ', suffix: ' #', format: BOLD };
    const item = { text: `${inParagraphStyle('loud')}${PARA}so`, styles: [STYLES.marked] };
    const back = await trip(item, withStyle('Marked', heading), ['loud', 'soft']);
    expect(back.reasons).toEqual([undefined]);
    expect(back.marks).toEqual(['soft', 'so']);
    expect(back.styles[0]).toBe('Marked');
    expect(back.again).toBe(back.file);
  });

  describe('in the second paragraph of a style that opens an alert', () => {
    const item = {
      text: `${inParagraphStyle(`one${PARA}two`)}${PARA}so`,
      styles: [STYLES.marked],
    };
    const alert = withStyle('Marked', {
      prefix: '> [!NOTE]\n',
      paraPrefix: '> ',
      format: BOLD,
    });

    it('refuses an edit, which would give the text a bold of its own', async () => {
      const back = await trip(item, alert, ['two', 'due']);
      expect(back.reasons).toEqual([['refused']]);
      expect(back.marks).toEqual(['one', 'two', 'so']);
      expect(back.styles.slice(0, 2)).toEqual(['Marked', 'Marked']);
    });

    it.each([
      ['an edit of the first', ['one', 'uno'], ['uno', 'two', 'so']],
      ['an edit after both', ['so', 'end'], ['one', 'two', 'end']],
      ['a delete of it', ['> **two**\n\n', ''], ['one', 'so']],
      ['a new bold quote after it', ['so', 'so\n\n> **new**'], ['one', 'two', 'so', '**new**']],
    ])('takes %s', async (_what, change, marks) => {
      const back = await trip(item, alert, change);
      expect(back.reasons).toEqual([undefined]);
      expect(back.marks).toEqual(marks);
      expect(back.again).toBe(back.file);
    });
  });

  it('keeps the look of an item whose layout gives the bold and the style', async () => {
    const back = await trip({ text: 'so loud' }, inLoud(['text'], LOUD), ['loud', 'soft']);
    expect(back.reasons).toEqual([undefined]);
    expect(back.looks).toEqual(['so soft']);
    expect(back.again).toBe(back.file);
  });

  it('gives a reason for a style that writes its marks alone', async () => {
    const unmarked = { ...LOUD, prefix: '', suffix: '' };
    const back = await trip(loudText(`a ${inStyle('loud')} b`), withStyle('Loud', unmarked), [
      'loud',
      'soft',
    ]);
    expect(back.reasons).toEqual([expect.arrayContaining(['style-unmarked'])]);
  });
});

/** A layout with its titles in bold, beside a style that writes headings in bold. */
function boldTitles(format: Scrformat): void {
  withStyle('Marked', { prefix: '## ', format: BOLD })(format);
  layouts(format).textSection.formatting = {
    override: true,
    title: { document: field(String.raw`{\b x}`) },
  };
}

describe('a file with marks around a prefix and a suffix, in an ingest', () => {
  const styles: FixtureStyle[] = [
    { name: 'Loud', id: 'S-LOUD', type: 'Char' },
    { name: 'Marked', id: STYLES.marked, type: 'Para+Char' },
  ];

  /** The trip of an item with this text, in a format with this style in bold. */
  const taken = (name: string, style: Partial<FormatStyleModel>, item: Partial<ItemSpec>) =>
    ingestTrip(
      withStyle(name, { format: BOLD, ...style }),
      [{ id: 'A', title: 'Alpha', text: '', ...item }],
      converting,
      styles,
    );

  it.each([
    ['a prefix of words', { prefix: 'Note: ' }, '**Note: one**'],
    ['a heading', { prefix: '## ' }, '## **one**'],
    ['a heading with hashes at its end', { prefix: '## ', suffix: ' ##' }, '## **one** ##'],
    ['an underlined heading', { prefix: '[', suffix: ']\n===' }, '**[one]**\n==='],
    ['an alert', { prefix: '> [!NOTE]\n> ' }, '> [!NOTE]\n> **one**'],
    ['an alert with no mark on its text', { prefix: '> [!NOTE]\n' }, '> [!NOTE]\n**one**'],
    ['brackets', { prefix: '[', suffix: ']' }, '**[one]**'],
    ['a container', { prefix: '::: note\n', suffix: '\n:::' }, '::: note\n**one**\n:::'],
  ])('knows a paragraph style by %s', async (_what, style, written) => {
    const trip = await taken('Marked', style, {
      text: `${inParagraphStyle('one')}${PARA}so`,
      styles: [STYLES.marked],
    });
    expect(trip.file).toContain(`# Alpha\n\n${written}\n\nso`);
    expect(trip.items).toEqual([['Alpha', 'one', 'so']]);
    expect(trip.styled).toContainEqual(['Marked', 'one']);
    expect(trip.again).toBe(trip.file);
  });

  it.each([
    ['in its middle', String.raw`p {\i i} z`, '**Note: p** ***i*** **z**', 'p _i_ z'],
    ['at its end', String.raw`p {\i i}`, '**Note: p** ***i***', 'p _i_'],
    ['in all of it', String.raw`{\i i}`, '**Note: *i***', '_i_'],
  ])('keeps the italics of the text %s', async (_what, text, written, marks) => {
    const trip = await taken(
      'Marked',
      { prefix: 'Note: ' },
      { text: `${inParagraphStyle(text)}${PARA}so`, styles: [STYLES.marked] },
    );
    expect(trip.file).toContain(written);
    expect(trip.marks).toEqual([marks, 'so']);
    expect(trip.again).toBe(trip.file);
  });

  it('knows no style by marks that leave some of the text out', async () => {
    const file = '# Alpha\n\n**Note: a** b **c**\n\nso';
    const format = withStyle('Marked', { prefix: 'Note: ', format: BOLD });
    const trip = await ingestTrip(format, file, converting, styles);
    expect(trip.items).toEqual([['Alpha', 'Note: a b c', 'so']]);
    expect(trip.again).toBe(file);
  });

  it('knows a heading by the look of the style that headings mean, with a raw markup style', async () => {
    const heading = withStyle('Heading 2', { prefix: '## ', format: BOLD });
    const trip = await ingestTrip(
      (format) => {
        heading(format);
        format.styles!.push({ name: 'Raw', id: 'F-RAW', type: 'Para', rawMarkup: true });
      },
      [
        {
          id: 'A',
          title: 'Alpha',
          text: `${inParagraphStyle('one')}${PARA}so`,
          styles: ['S-H2'],
        },
      ],
      converting,
      [
        { name: 'Heading 2', id: 'S-H2', type: 'Para+Char' },
        { name: 'Raw', id: 'S-RAW', type: 'Para' },
      ],
    );
    expect(trip.file).toBe('# Alpha\n\n## **one**\n\nso');
    expect(trip.items).toEqual([['Alpha', 'one', 'so']]);
    expect(trip.styled).toContainEqual(['Heading 2', 'one']);
    expect(trip.again).toBe(trip.file);
  });

  it('starts a section at a heading with no marks, beside a style that writes them', async () => {
    const file = '# Alpha\n\n## Beta\n\nso';
    const trip = await ingestTrip(boldTitles, file, converting, styles);
    expect(trip.items).toEqual([['Alpha'], ['Beta', 'so']]);
    expect(trip.again).toBe(trip.file);
  });

  it('takes the text after a paragraph out of it, with no bold', async () => {
    const trip = await taken(
      'Marked',
      { prefix: 'Note: ', suffix: ' (end)', format: undefined },
      { text: `${inParagraphStyle('one')}${PARA}so`, styles: [STYLES.marked] },
    );
    expect(trip.items).toEqual([['Alpha', 'one', 'so']]);
    expect(trip.again).toBe(trip.file);
  });

  it('knows a character style', async () => {
    const trip = await taken('Loud', LOUD, loudText(`a ${inStyle('loud')} b`));
    expect(trip.file).toContain('a **[loud]** b');
    expect(trip.items).toEqual([['Alpha', 'a loud b']]);
    expect(trip.styled).toContainEqual(['Loud', 'loud']);
    expect(trip.again).toBe(trip.file);
  });

  it('compiles the text of a layout to the same file', async () => {
    const items = [{ id: 'A', title: 'Alpha', text: 'loud' }];
    const trip = await ingestTrip(inLoud(['text'], LOUD), items, converting, styles);
    expect(trip.file).toContain('[loud]');
    expect(trip.items).toEqual([['Alpha', 'loud']]);
    expect(trip.again).toBe(trip.file);
  });
});
