import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { compile, layouts, LINKS, linkTo, multiMarkdown } from '../../test/compile-project.ts';
import { field, STYLES } from '../../test/fixture.ts';
import type { FixtureStyle } from '../../test/fixture.ts';
import { bare, roundTrip } from '../../test/round-trip.ts';
import { compileOn, inParagraphStyle } from '../../test/setting-trial.ts';
import { SHORT_DATE } from '../project/date-types.ts';
import type { Scrformat } from './scrformat.ts';
import type { FormatStyleModel, SectionLayoutModel } from './scrformat-layouts.ts';

/** The end of a paragraph in RTF. */
const PARA = '\\\n';

/** Bare sections, whose text layout and format are then changed. */
const changed =
  (layout: (layout: SectionLayoutModel) => void, format: (format: Scrformat) => void = () => {}) =>
  (model: Scrformat) => {
    bare(model);
    layout(layouts(model).textSection);
    format(model);
  };

/** Titles between a prefix and a suffix. */
const numbered = (layout: SectionLayoutModel) =>
  void (layout.titles = { prefix: { text: 'Nr ' }, suffix: { text: ' end' } });

/** The options of the gear button of the Section Layouts pane. */
const options = (asked: Partial<NonNullable<Scrformat['formattingOptions']>>) =>
  changed(
    numbered,
    (format) =>
      void (format.formattingOptions = {
        notesBeforeText: true,
        includeSubtitles: false,
        ...asked,
      }),
  );

const UNTITLED: ItemSpec[] = [
  { id: 'A', title: 'Alpha', text: 'One' },
  { id: 'B', text: 'First words\\\nmore' },
];

/** The compile of the items with the options of the gear button. */
const untitled = (asked: Parameters<typeof options>[0]) =>
  compile({ items: UNTITLED, format: options(asked) });

/** Where a format's file holds the opening words in capitals, and the option beside them. */
const OPENING_WORDS = 'CompileFormat/SectionLayouts/Layout/UppercasedFirstWords';

describe('the opening words of a section', () => {
  // Scrivener saves the option as `No` where it is on, and leaves it out where it is off.
  it.each([
    ['off', {}],
    ['on', { [`${OPENING_WORDS}@AfterPageBreaksOnly`]: 'No' }],
  ])(
    'are in capitals with no page break before them, with the option for it %s',
    async (_, option) => {
      const set = { [OPENING_WORDS]: '2', ...option };
      const { text, warnings } = await compileOn({ text: 'one two three', set });
      expect(text).toContain('ONE TWO three');
      expect(warnings).toEqual([]);
    },
  );
});

describe('an item with no title', () => {
  it('has its prefix and suffix alone, unless the format says otherwise', async () => {
    expect(await untitled({})).toContain('# Nr  end\n\nFirst words');
    expect(await untitled({ placeholderTitles: true })).toContain(
      '# Nr First words end\n\nFirst words',
    );
    expect(await untitled({ plainPlaceholderTitles: true })).toBe(
      '# Nr Alpha end\n\nOne\n\nFirst words\nmore',
    );
    expect(await untitled({ placeholderTitles: true, plainPlaceholderTitles: true })).toBe(
      '# Nr Alpha end\n\nOne\n\n# First words\n\nFirst words\nmore',
    );
  });

  it('is what a link to its placeholder title names', async () => {
    const items = [
      { id: 'A', title: 'Alpha', text: linkTo('B', 'here') },
      { id: 'B', text: 'First words' },
    ];
    const format = multiMarkdown(options({ placeholderTitles: true }));
    expect(await compile({ items, format, compile: LINKS })).toContain(
      '[here][Nr First words end]',
    );
  });

  it('takes the title that a person puts in the place of its placeholder', async () => {
    const trip = await roundTrip({
      a: { title: '', text: 'First words' },
      fixture: { format: options({ placeholderTitles: true }) },
      change: ['Nr First words', 'Nr Omega'],
    });
    expect(trip.again).toBe(trip.file);
    expect(trip.title).toBe('Omega');
  });
});

describe('a run-in title', () => {
  it('runs its last line into the text, where it has more than one', async () => {
    const format = changed(
      (layout) => void (layout.titles = { prefix: { text: 'Nr\n' }, runInHead: true }),
    );
    expect(await compile({ items: [{ id: 'A', title: 'Alpha', text: 'One' }], format })).toBe(
      'Nr\nAlpha One',
    );
  });
});

/** The compile of an empty line in a style between two lines of text in it. */
const ranged = (skipStyles: boolean) =>
  compile({
    items: [
      {
        id: 'A',
        title: 'Alpha',
        text: inParagraphStyle(`p${PARA}${PARA}${PARA}q`),
        styles: [STYLES.marked],
      },
    ],
    format: changed((layout) => void (layout.blankLineSeparator = { skipStyles, text: '***' })),
  });

describe('the blank line separator', () => {
  const styled = `One${PARA}${PARA}${inParagraphStyle('')}${PARA}${inParagraphStyle(' ')}${PARA}Two`;
  const compiled = (skipStyles: boolean) =>
    compile({
      items: [{ id: 'A', title: 'Alpha', text: styled, styles: [STYLES.marked] }],
      format: changed((layout) => void (layout.blankLineSeparator = { skipStyles, text: '***' })),
    });

  it('keeps an empty line whose styled range holds content, with Ignore blank lines using styles', async () => {
    expect(await ranged(true)).toBe('# Alpha\n\n| p\n\n\n| q');
    expect(await ranged(false)).toBe('# Alpha\n\n| p\n***\n***\n| q');
  });

  it('leaves a line of spaces in a style with Ignore blank lines using styles, and no empty one', async () => {
    expect(await compiled(true)).toBe('# Alpha\n\nOne\n***\n***\n|  \nTwo');
    expect(await compiled(false)).toBe('# Alpha\n\nOne\n***\n***\n***\nTwo');
  });
});

/** The project's Quote style, which the format gives this text. */
const QUOTES: FixtureStyle[] = [{ id: 'S-Q', name: 'Lined', type: 'Para' }];
const lined = (style: Partial<FormatStyleModel>) =>
  changed(
    () => {},
    ({ styles }) => void styles!.push({ name: 'Lined', id: 'F-Q', type: 'Para', ...style }),
  );

/** Two paragraphs in the project's Lined style. */
const LINED = inParagraphStyle(`One${PARA}Two`);

/** The compile of text in the Lined style, which the format gives this text. */
const inLined = (style: Partial<FormatStyleModel>, text = LINED) =>
  compile({
    items: [{ id: 'A', title: 'Alpha', text, styles: ['S-Q'] }],
    format: lined(style),
    styles: QUOTES,
  });

describe('a paragraph suffix', () => {
  const a = { text: LINED, styles: ['S-Q'] };
  const ALL = { prefix: '{{', suffix: '}}', paraPrefix: '| ', paraSuffix: '!' };

  it('ends each paragraph of the style, inside its suffix', async () => {
    expect(await inLined(ALL)).toBe('# Alpha\n\n{{| One!\n| Two!}}');
    expect(await inLined({ paraSuffix: '!' })).toBe('# Alpha\n\nOne!\nTwo!');
    // The style ends at the start of the line after it, and an empty line takes nothing.
    const after = `<$Scr_Ps::0>One${PARA}${PARA}Two${PARA}<!$Scr_Ps::0>Three`;
    expect(await inLined(ALL, after)).toBe('# Alpha\n\n{{| One!\n\n| Two!}}\nThree');
  });

  it.each([
    ['with a suffix after it', ALL],
    ['alone after a paragraph prefix', { paraPrefix: '<p>', paraSuffix: '</p>' }],
  ])('goes from the words that come back, %s', async (_what, style) => {
    const trip = await roundTrip({
      a,
      fixture: { format: lined(style), styles: QUOTES },
      change: ['Two', 'Dos'],
    });
    expect(trip.reasons).toEqual([undefined]);
    expect(trip.again).toBe(trip.file);
    expect(trip.text).toEqual(['One', 'Dos']);
    expect(trip.styles).toEqual(['Lined', 'Lined']);
  });
});

/** What a link to the title Beta becomes, by the pane's choices and the title's prefix. */
async function link(
  update: { prefixOnly?: boolean; excludeSuffix?: boolean },
  prefix: string,
  separator?: { override: boolean; text: string; newlinesOnly?: boolean },
  titles = true,
) {
  const compiled = await compile({
    items: [
      { id: 'A', title: 'Alpha', text: `See ${linkTo('B', 'Beta')}.` },
      { id: 'B', title: 'Beta', section: 'T-HEADING', text: 'Two' },
    ],
    format: multiMarkdown((format) => {
      bare(format);
      const { heading } = layouts(format);
      heading.include = { titles, text: true };
      delete heading.prefix;
      delete heading.suffix;
      heading.titles = { prefix: { text: prefix }, suffix: { text: ' (end)' } };
      format.titleLinks = {
        updateLinksWithPrefixAndSuffix: { update: true, ...update },
        ...(separator ? { prefixSeparator: separator } : {}),
      };
    }),
    compile: LINKS,
  });
  return /See \[(.*?)\]\[/.exec(compiled)![1];
}

describe('the links of Document Title Links', () => {
  it('take the prefix alone, or leave the suffix out', async () => {
    expect(await link({}, 'Chapter 2: ')).toBe('Chapter 2: Beta (end)');
    expect(await link({ prefixOnly: true }, 'Chapter 2\n')).toBe('Chapter 2');
    expect(await link({ excludeSuffix: true }, 'Chapter 2: ')).toBe('Chapter 2: Beta');
    expect(await link({ prefixOnly: true }, '')).toBe('Beta (end)');
  });

  it("put the format's separator in place of the one after the prefix", async () => {
    const own = { override: true, text: ' - ' };
    expect(await link({}, 'Chapter 2: ', own)).toBe('Chapter 2 - Beta (end)');
    expect(await link({}, 'Chapter 2\n', own)).toBe('Chapter 2 - Beta (end)');
    expect(await link({}, 'Chapter 2: ', { ...own, override: false })).toBe(
      'Chapter 2: Beta (end)',
    );
    expect(await link({}, '', own)).toBe('Beta (end)');
    expect(await link({}, 'Chapter 2: ', own, false)).toBe('Chapter 2: (end)');
  });

  it('put it only after a prefix that ends in a line break, where the format says', async () => {
    const own = { override: true, text: ' - ', newlinesOnly: true };
    expect(await link({}, 'Chapter 2: ', own)).toBe('Chapter 2: Beta (end)');
    expect(await link({}, 'Chapter 2:\n', own)).toBe('Chapter 2: - Beta (end)');
  });
});

describe('the notes of a layout', () => {
  it('go before the text where the format holds no choice', async () => {
    const format = changed(
      (layout) => void (layout.include = { text: true, notes: true }),
      (model) => {
        delete model.formattingOptions;
      },
    );
    const items = [{ id: 'A', title: 'Alpha', text: 'One', notes: 'note' }];
    expect(await compile({ items, format })).toBe('note\n\nOne');
  });
});

/** A layout that writes the metadata above the text. */
const listed = changed((layout) => void (layout.include = { text: true, metadata: true }));

/** The compile of an item with values in the fixture's custom fields, beside one of each type. */
const fields = (custom: Record<string, string>) =>
  compile({
    items: [{ id: 'A', title: 'Alpha', text: 'One', custom }],
    format: listed,
    scrivx: (scrivx) => {
      scrivx.customFields = [
        { id: 'note', type: 'Text', title: 'Note' },
        {
          id: 'pick',
          type: 'List',
          title: 'Pick',
          listOptions: { none: 'None', options: [{ id: '0', name: 'First' }] },
        },
        { id: 'done', type: 'Checkbox', title: 'Done' },
        { id: 'due', type: 'Date', title: 'Due', dateType: SHORT_DATE },
      ];
    },
  });

describe('the metadata of a layout', () => {
  it('has a line for each List and Checkbox field, and for a Text or Date field with a value', async () => {
    expect(await fields({ note: 'words', pick: '0' })).toMatch(
      /\tLabel:\tNo Label\n\tNote:\twords\n\tPick:\tFirst\n\tDone:\tNo\n\nOne$/,
    );
    expect(await fields({})).toMatch(/\tLabel:\tNo Label\n\tPick:\tNone\n\tDone:\tNo\n\nOne$/);
    expect(await fields({ done: 'Yes', due: '2026-11-11 20:09:00.00000 -0500' })).toMatch(
      /\tDone:\tYes\n\tDue:\t11\/1[12]\/2?0?26\n\nOne$/,
    );
  });

  it('stops on a date that it cannot read', async () => {
    await expect(fields({ due: 'soon' })).rejects.toThrow(
      'with the Date field "Due", whose date or format it cannot write',
    );
  });

  it('turns the spacing of the metadata and the synopsis into empty lines', async () => {
    const sample = { document: field(String.raw`\pard\sa240 x`) };
    const format = (converts: boolean) =>
      changed(
        (layout) => {
          layout.include = { text: true, synopses: true };
          layout.formatting = { synopsis: sample };
        },
        (model) => {
          model.transformations!.plainTextConversion = {
            state: converts ? 'On' : 'Off',
            conversion: 'Para',
          };
        },
      );
    const items = [{ id: 'A', title: 'Alpha', text: 'One', synopsis: 'gist\nmore' }];
    expect(await compile({ items, format: format(true) })).toBe('gist\n\nmore\n\n\nOne');
    expect(await compile({ items, format: format(false) })).toBe('gist\nmore\n\nOne');
  });
});
