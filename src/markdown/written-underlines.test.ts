/** The lines under a heading that a project's own styles, layouts and separators write, in an ingest. */
import { describe, expect, it } from 'vite-plus/test';
import { layouts } from '../../test/compile-project.ts';
import { field, STYLES } from '../../test/fixture.ts';
import type { FixtureStyle } from '../../test/fixture.ts';
import { ingestTrip } from '../../test/layout-ingest.ts';
import { bare } from '../../test/round-trip.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { inParagraphStyle, inStyle } from '../../test/setting-trial.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import type { FormatStyleModel, SectionLayoutModel } from '../compile/scrformat-layouts.ts';

const BOLD = field(String.raw`{\b x}`);

const STYLED: FixtureStyle[] = [
  { name: 'Marked', id: STYLES.marked, type: 'Para+Char' },
  { name: 'Loud', id: 'S-LOUD', type: 'Char' },
];

function converting({ projectSettings: { options } }: CompileXml) {
  options.convertRichTextToMmd = { convert: true, doNotEscape: true };
}

/** Converts, with a replacement that writes a line under its text. */
function replaced(settings: CompileXml): void {
  converting(settings);
  settings.projectSettings.replacements = [{ replace: '§', with: '\n---' }];
}

/** Bare sections, in a format with this style in place of its own of the name. */
const withStyle =
  (style: Partial<FormatStyleModel>, name = 'Marked') =>
  (format: Scrformat) => {
    bare(format);
    format.styles = [
      ...format.styles!.filter((held) => held.name !== name),
      { name, id: `F-${name}`, type: 'Para+Char', ...style },
    ];
  };

/** Bare sections, whose layout is changed so. */
const withLayout = (change: (layout: SectionLayoutModel) => void) => (format: Scrformat) => {
  bare(format);
  change(layouts(format).textSection);
};

/** The document of a layout's prefix or suffix, a paragraph for each line. */
const linesOf = (...lines: string[]) => ({ document: field(lines.join('\\\n')) });

/** The same separator before each section. */
function separated(type: string, text: string) {
  return (layout: SectionLayoutModel): void => {
    const own = { type, text };
    const afterOverride = { use: false, type: 'Single', text: '' };
    layout.separators = { before: own, between: own, afterOverride };
  };
}

const ITEMS = [
  { id: 'A', title: 'Alpha', text: `x${PARA}z` },
  { id: 'B', title: 'Beta', text: 'y' },
];

/** The titles and the texts that a file with one typed heading of each kind comes in as. */
const itemsOf = async (format: (format: Scrformat) => void, file: string) =>
  (await ingestTrip(format, file, converting, STYLED)).items;

describe('a line under a heading that a style writes', () => {
  it.each([
    ['with a line of =', { prefix: 'N: ', suffix: '.\n===' }],
    ['with a line of -', { prefix: 'N: ', suffix: '\n---' }],
    ['with a line end after it', { prefix: 'N: ', suffix: '\n---\n' }],
    ['in bold', { prefix: 'N: ', suffix: '\n---', format: BOLD }],
    ['after each paragraph', { paraPrefix: 'N: ', paraSuffix: '.\n---' }],
    ['with no text before it', { suffix: '\n---' }],
  ])('starts no section: %s', async (_, style) => {
    const text = `${inParagraphStyle('one')}${PARA}so`;
    const items = [{ id: 'A', title: 'Alpha', text, styles: [STYLES.marked] }];
    const trip = await ingestTrip(withStyle(style), items, converting, STYLED);
    expect(trip.file).toMatch(/\n(===|---)\n/);
    expect(trip.items).toHaveLength(1);
  });

  it('comes back in the style', async () => {
    const text = `${inParagraphStyle('one')}${PARA}so`;
    const items = [{ id: 'A', title: 'Alpha', text, styles: [STYLES.marked] }];
    const style = withStyle({ prefix: 'N: ', suffix: '.\n===' });
    const trip = await ingestTrip(style, items, converting, STYLED);
    expect(trip.file).toBe('# Alpha\n\nN: one.\n===\n\nso');
    expect(trip.items).toEqual([['Alpha', 'one', 'so']]);
    expect(trip.styled).toContainEqual(['Marked', 'one']);
    expect(trip.again).toBe(trip.file);
  });

  it('starts none under text in a character style', async () => {
    const text = `a ${inStyle('loud')}${PARA}so`;
    const items = [{ id: 'A', title: 'Alpha', text, styles: ['S-LOUD'] }];
    const style = withStyle({ type: 'Char', prefix: '[', suffix: ']\n---' }, 'Loud');
    const trip = await ingestTrip(style, items, converting, STYLED);
    expect(trip.file).toBe('# Alpha\n\na [loud]\n---\n\nso');
    expect(trip.items).toEqual([['Alpha', 'a loud', 'so']]);
    expect(trip.again).toBe(trip.file);
  });

  it.each([
    ['ends its run', 'N: one\n\ntwo.\n---', [['Alpha', 'one', 'two', 'so']]],
    [
      'has more of the run before it',
      'N: one\n\nmid\n\ntwo.\n---',
      [['Alpha', 'one', 'mid', 'two', 'so']],
    ],
  ])('starts none where the heading %s', async (_, middle, items) => {
    const style = withStyle({ prefix: 'N: ', suffix: '.\n---' });
    expect(await itemsOf(style, `# Alpha\n\n${middle}\n\nso`)).toEqual(items);
  });

  it.each([
    ['has none of its text', 'Typed\n---', {}],
    ['has other text at its end', 'N: typed\n---', {}],
    ['stands after a run that ended', 'N: one.\n---\n\ntyped.\n---', {}],
    ['stands after a list', 'N: one\n\n* a\n\ntyped.\n---', {}],
    ['stands after text of no run', 'one\n\ntyped.\n---', {}],
    [
      'stands after a line that the run can not have',
      'N: M: one\n\nmid\n\nM: typed.\n---',
      { paraPrefix: 'M: ' },
    ],
  ])('starts one where the heading %s', async (_, middle, more) => {
    const style = withStyle({ prefix: 'N: ', suffix: '.\n---', ...more });
    const items = await itemsOf(style, `# Alpha\n\n${middle}\n\nso`);
    expect(items.at(-1)).toEqual([expect.stringMatching(/typed/i), 'so']);
  });
});

describe('a line under a heading that a layout writes', () => {
  it.each<[string, (layout: SectionLayoutModel) => void, string]>([
    [
      'its prefix',
      (layout) => {
        layout.prefix = linesOf('Part of <$title>', '---', '', '');
      },
      'Part of Beta\n---\n\n# Beta',
    ],
    [
      'its prefix, after the title',
      (layout) => {
        layout.titles = { mmdHashCount: 0 };
        layout.prefix = { afterTitle: true, ...linesOf('===', '', '') };
      },
      'Beta\n===\n\ny',
    ],
    [
      'its suffix, right under the text',
      (layout) => {
        layout.suffix = linesOf('', '---');
      },
      'z\n---\n\n# Beta',
    ],
    [
      'its suffix, under its own text',
      (layout) => {
        layout.suffix = linesOf('', '', 'End (<$title>)', '===');
      },
      'End (Alpha)\n===\n\n# Beta',
    ],
    [
      'the suffix of its title',
      (layout) => {
        layout.titles = { mmdHashCount: 0, suffix: { text: '\n===' } };
      },
      'Beta\n===\ny',
    ],
    [
      'the prefix of its title',
      (layout) => {
        layout.titles = { mmdHashCount: 0, prefix: { text: 'Part\n---\n\n' } };
      },
      'Part\n---\n\nBeta\ny',
    ],
    ['a separator', separated('Custom', '\n\nNext\n---\n\n'), 'Next\n---\n\n\n# Beta'],
    [
      'its prefix, after a single return',
      (layout) => {
        layout.prefix = linesOf('---', '', '');
        separated('Single', '')(layout);
      },
      'z  \n---\n\n# Beta',
    ],
  ])('comes back to the same items and file: %s', async (_, change, written) => {
    const trip = await ingestTrip(withLayout(change), ITEMS, converting, STYLED);
    expect(trip.file).toContain(written);
    expect(trip.items.map(([title, ...text]) => [title, ...text.filter(Boolean)])).toEqual([
      ['Alpha', 'x', 'z'],
      ['Beta', 'y'],
    ]);
    expect(trip.again).toBe(trip.file);
  });

  it.each<[string, (layout: SectionLayoutModel) => void]>([
    ['other text', separated('Custom', '\n\nNext\n---\n\n')],
    ['a rule after an empty line', separated('Custom', '\n\n---\n\n')],
  ])(
    'starts a section where the heading is typed, beside a separator with %s',
    async (_, change) => {
      const items = await itemsOf(withLayout(change), '# Alpha\n\nx\n\nTyped\n---\n\nso');
      expect(items).toEqual([
        ['Alpha', 'x'],
        ['Typed', 'so'],
      ]);
    },
  );

  it('starts none where a replacement writes the line', async () => {
    const trip = await ingestTrip(bare, '# Alpha\n\nx\n---\n\nso', replaced, STYLED);
    expect(trip.items).toEqual([['Alpha', 'x', 'so']]);
  });
});
