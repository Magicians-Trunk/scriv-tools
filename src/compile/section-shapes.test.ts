import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject, STYLES } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { layouts, linkTo, titled } from '../../test/compile-project.ts';
import { converting, NUMBERS, TABLE } from '../../test/layout-text.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import type { Shaper } from '../rtf/shaper.ts';
import type { FormatStyle } from './compile-format.ts';
import { compiledPieces } from './item-compile.ts';
import type { SectionLayout } from './section-layout.ts';

/** Fixtures of Scrivener's, which between them use most of what a compile does. */
const SAMPLES = [
  'basic',
  'boundaries',
  'followups',
  'keywords',
  'leftovers',
  'links',
  'notes',
  'order',
  'placeholders',
  'raw-markup',
  'replacements',
  'sample-repository-docs',
  'sitting-groups',
  'sitting-rich-text',
  'sitting-title-links',
  'spacing',
  'tables',
  'title-links',
];

/** When each compile of these tests runs. */
const NOW = new Date('2026-05-04T10:20:30');

/** Changes a model before its compile. */
type Change = (model: ScrivenerModel) => void;

/** The compile of the item A, with each range of its text and the settings that shaped it. */
async function shaped(
  options: Partial<FixtureOptions>,
  change: Change = () => {},
  text = 'one',
): Promise<{ text: string; ranges: [text: string, by: Shaper, isAround: boolean][] }> {
  const project = await fixtureProject({ items: [{ id: 'A', title: 'A', text }], ...options });
  const model = await readModel(project);
  change(model);
  const { pieces, shapes } = await compiledPieces(model, { keepsShapers: true });
  expect((await compiledPieces(model)).pieces).toEqual(pieces);
  const [piece] = pieces.get('A')!;
  return {
    text: piece!,
    ranges: shapes!
      .get('A')![0]!
      .map(({ start, end, by, isAround }) => [piece!.slice(start, end), by, isAround === true]),
  };
}

/** The layout of the item A. */
const layoutIn = ({ format }: ScrivenerModel): SectionLayout => format.layouts.get('L-TEXT')!;

/** Gives a style of the format what the change says. */
const styled =
  (name: string, change: Partial<FormatStyle>): Change =>
  ({ format }) =>
    void format.styles.set(name, { ...format.styles.get(name)!, ...change });

describe('the settings that shaped a compile', () => {
  it.each(SAMPLES)('leaves the compile of %s as it is, byte for byte', async (name) => {
    const { dir, held } = heldFixture(`${name}.scriv`);
    const model = await readModel(await openInMemory(dir, held()));
    const asked = await compiledPieces(model, { now: NOW, keepsShapers: true });
    const plain = await compiledPieces(model, { now: NOW });
    const { shapes, ...rest } = asked;
    expect(rest).toEqual(plain);
    expect([...shapes!.keys()]).toEqual([...plain.pieces.keys()]);
  });

  it('names the layout, its prefix and its suffix, and the section type that gives it', async () => {
    const { ranges } = await shaped({});
    expect(ranges).toContainEqual([
      '::: {file=""}\n\n',
      { layout: 'L-TEXT', settings: ['section-layouts/prefix'] },
      false,
    ]);
    expect(ranges).toContainEqual([
      '\n\n:::',
      { layout: 'L-TEXT', settings: ['section-layouts/suffix'] },
      false,
    ]);
    expect(ranges).toContainEqual([
      'one',
      { layout: 'L-TEXT', settings: ['section-layouts/text'] },
      true,
    ]);
    expect(ranges).toContainEqual([
      '::: {file=""}\n\none\n\n:::',
      { sectionType: expect.any(String), settings: ['section-types/layout'] },
      true,
    ]);
  });

  it('names what shaped a title: its hashes, its prefix and suffix, their cases and styles', async () => {
    const { ranges, text } = await shaped({ format: titled(true) }, (model) => {
      const layout = layoutIn(model);
      layout.titles = {
        ...layout.titles,
        prefix: [{ kind: 'text', text: 'PART ' }],
        typedPrefix: [{ kind: 'text', text: 'Part ' }],
        suffix: [{ kind: 'text', text: ' END' }],
        typedSuffix: [{ kind: 'text', text: ' end' }],
        titleCase: 'Uppercase',
        prefixCase: 'Uppercase',
        suffixCase: 'Uppercase',
        prefixInsideHashes: true,
        suffixInsideHashes: true,
      };
      layout.styles = {
        title: { character: 'Code Span' },
        titlePrefix: { paragraph: 'Heading 1' },
      };
    });
    expect(text).toContain('PART');
    const settings = ranges.flatMap(([, by]) => by.settings);
    expect(settings).toEqual(
      expect.arrayContaining([
        'section-layouts/hash-count',
        'section-layouts/closing-hashes',
        'section-layouts/title',
        'section-layouts/title-case',
        'section-layouts/title-style',
        'section-layouts/title-prefix',
        'section-layouts/title-prefix-case',
        'section-layouts/title-prefix-style',
        'section-layouts/prefix-inside-hashes',
        'section-layouts/title-suffix',
        'section-layouts/title-suffix-case',
        'section-layouts/suffix-inside-hashes',
        'markdown-options/code-span-style',
        'styles/paragraph-style-prefix',
      ]),
    );
  });
});

describe('the settings that shaped the text of a document', () => {
  it("names only the suffix of the style of a title's prefix, where it has no prefix", async () => {
    const { ranges } = await shaped({ format: titled(true) }, (model) => {
      styled('Heading 1', { prefix: '', suffix: ' }' })(model);
      const layout = layoutIn(model);
      layout.titles = {
        ...layout.titles,
        prefix: [{ kind: 'text', text: 'Part ' }],
        typedPrefix: [{ kind: 'text', text: 'Part ' }],
      };
      layout.styles = { titlePrefix: { paragraph: 'Heading 1' } };
    });
    expect(ranges.map(([, by]) => by)).toContainEqual({
      style: 'Heading 1',
      settings: ['styles/paragraph-style-suffix'],
    });
  });

  it('names a run-in title, a placeholder title, and leaves out a title with no text', async () => {
    const { ranges } = await shaped(
      { items: [{ id: 'A', text: 'one two' }], format: titled(false) },
      (model) => {
        model.format.placeholderTitles = true;
        layoutIn(model).titles = { ...layoutIn(model).titles, runIn: true };
      },
    );
    const settings = ranges.flatMap(([, by]) => by.settings);
    expect(settings).toContain('section-layouts/run-in-head');
    expect(settings).toContain('section-layouts/placeholder-titles');
    expect(settings).not.toContain('section-layouts/title-prefix');
  });

  it('names a paragraph style, and what it writes at each end', async () => {
    const text = '<$Scr_Ps::0>one<!$Scr_Ps::0>\\\ntwo';
    const { ranges } = await shaped(
      { items: [{ id: 'A', title: 'A', text, styles: [STYLES.heading] }] },
      styled('Heading 1', {
        prefix: '# ',
        suffix: ' #',
        paraPrefix: 'a',
        paraSuffix: 'b',
        rawMarkup: true,
        headerLevel: 2,
      }),
    );
    const held = ranges.filter(([, by]) => by.style === 'Heading 1');
    expect(held).toEqual(
      expect.arrayContaining([
        ['# ', { style: 'Heading 1', settings: ['styles/paragraph-style-prefix'] }, false],
        ['a', { style: 'Heading 1', settings: ['styles/paragraph-prefix'] }, false],
        ['b', { style: 'Heading 1', settings: ['styles/paragraph-suffix'] }, false],
        [' #', { style: 'Heading 1', settings: ['styles/paragraph-style-suffix'] }, false],
      ]),
    );
    expect(ranges.some(([part, by]) => part === 'two' && by.style !== undefined)).toBe(false);
  });

  it('names a title prefix and suffix as they are typed, with no style that the format lacks', async () => {
    const { ranges } = await shaped({ format: titled(false) }, (model) => {
      const { titles } = layoutIn(model);
      layoutIn(model).titles = {
        ...titles,
        prefix: [{ kind: 'text', text: 'Part ' }],
        suffix: [{ kind: 'text', text: ' end' }],
        prefixInsideHashes: false,
        suffixInsideHashes: false,
      };
      layoutIn(model).styles = { titleSuffix: { paragraph: 'Gone', character: 'Gone' } };
    });
    expect(ranges).toContainEqual([
      'Part ',
      { layout: 'L-TEXT', settings: ['section-layouts/title-prefix'] },
      false,
    ]);
    expect(ranges).toContainEqual([' end', { style: 'Gone', settings: [] }, false]);
  });

  it.each([
    ['a block quote', STYLES.blockQuote, 'Block Quote', 'markdown-options/block-quote-style'],
    ['a code block', STYLES.codeBlock, 'Code Block', 'markdown-options/code-block-style'],
  ])('names the use of a style as %s, and the look it gives', async (_kind, id, name, setting) => {
    const text = '<$Scr_Ps::0>one<!$Scr_Ps::0>';
    const { ranges } = await shaped(
      { items: [{ id: 'A', title: 'A', text, styles: [id] }] },
      styled(name, { look: { bold: true } }),
    );
    expect(ranges.map(([, by]) => by)).toContainEqual({ settings: [setting] });
    const held = ranges.filter(([, by, isAround]) => isAround && by.style === name);
    expect(held[0]![1].settings).toContain('styles/look');
  });

  it('names a character style, with its prefix, its suffix, its look and its raw markup', async () => {
    const text = 'a <$Scr_Cs::0>one<!$Scr_Cs::0>';
    const { ranges } = await shaped(
      { items: [{ id: 'A', title: 'A', text, styles: [STYLES.codeSpan] }] },
      styled('Code Span', { prefix: '<', suffix: '>', rawMarkup: true, look: { bold: true } }),
    );
    expect(ranges.map(([, by]) => by)).toContainEqual({
      style: 'Code Span',
      settings: [
        'styles/character-style-prefix',
        'styles/character-style-suffix',
        'styles/raw-markup',
        'styles/look',
      ],
    });
  });

  it("tells the layout's style of a text from a style in the text itself", async () => {
    const text = 'a <$Scr_Cs::0>one<!$Scr_Cs::0>';
    const { ranges } = await shaped(
      { items: [{ id: 'A', title: 'A', text, styles: [STYLES.codeSpan] }] },
      (model) => {
        styled('Code Span', { prefix: '<', suffix: '>' })(model);
        layoutIn(model).styles = { text: { paragraph: 'Heading 1' } };
      },
    );
    const styles = ranges.filter(([, { style }]) => style === 'Code Span');
    expect(styles).toHaveLength(1);
    expect(ranges.some(([, { settings }]) => settings.includes('section-layouts/text-style'))).toBe(
      true,
    );
  });

  it('names the layout that puts a text in a character style', async () => {
    const { ranges } = await shaped({}, (model) => {
      layoutIn(model).styles = { text: { character: 'Code Span' } };
    });
    expect(ranges).toContainEqual([
      '`one`',
      { layout: 'L-TEXT', settings: ['section-layouts/text-style'] },
      false,
    ]);
  });

  it('names the header level of a style, where the conversion writes its hashes', async () => {
    const text = '<$Scr_Ps::0>one<!$Scr_Ps::0>';
    const { text: written, ranges } = await shaped(
      { items: [{ id: 'A', title: 'A', text, styles: [STYLES.heading] }], compile: converting },
      styled('Heading 1', { prefix: '', headerLevel: 2 }),
    );
    expect(written).toContain('## one');
    expect(ranges.map(([, by]) => by)).toContainEqual({
      style: 'Heading 1',
      settings: ['styles/header-level'],
    });
  });

  it('names each replacement row that ran, by its place, also one that takes the text out', async () => {
    const row = { regex: false, caseSensitive: true };
    const { text, ranges } = await shaped(
      {},
      ({ settings, format }) => {
        settings.replacements.splice(
          0,
          Infinity,
          { ...row, replace: 'absent', with: 'x' },
          { ...row, replace: 'one', with: 'uno' },
          { ...row, replace: ' lost', with: '' },
        );
        format.replacements.splice(
          0,
          Infinity,
          { ...row, regex: true, replace: 'u(n)o', with: '$1' },
          { ...row, replace: 'w$@y', with: 'z$@' },
        );
      },
      'one lost way',
    );
    expect(text).toContain('n za');
    const rows = ranges.filter(([, by]) => by.row !== undefined);
    expect(rows).toEqual([
      [
        'n',
        { settings: ['replacements/project-replace', 'replacements/project-with'], row: 1 },
        false,
      ],
      [
        '',
        { settings: ['replacements/project-replace', 'replacements/project-with'], row: 2 },
        false,
      ],
      [
        'n',
        { settings: ['replacements/format-replace', 'replacements/format-with'], row: 0 },
        false,
      ],
      [
        'za',
        { settings: ['replacements/format-replace', 'replacements/format-with'], row: 1 },
        false,
      ],
    ]);
  });

  it('names the setting that makes smart punctuation plain, where it changed the text', async () => {
    const { ranges } = await shaped({}, undefined, 'a \\u8220?b');
    expect(ranges).toContainEqual([
      '"',
      { settings: ['transformations/plain-punctuation'] },
      false,
    ]);
  });
});

/** The settings that shaped what stands between two texts of the compile, and nothing around it. */
function between({ text, ranges }: Awaited<ReturnType<typeof shaped>>, gap: string) {
  expect(text).toContain(gap);
  return ranges.filter(([held, , isAround]) => held === '' && !isAround).map(([, by]) => by);
}

/** Turns paragraph spacing into empty lines, with the layout's own spacing. */
function spaced(model: ScrivenerModel) {
  model.format.paragraphSpacing = true;
  layoutIn(model).textSpacing = { spaceAfter: 240 };
}

/** Converts lists and tables. */
function converts({ settings }: ScrivenerModel) {
  settings.text.convertLists = true;
}

/** Escapes no special characters, as the option has it off. */
const plainEscapes = ({ settings }: ScrivenerModel) =>
  void Object.assign(settings.text.richText!, { escape: false });

describe('the settings of an escape', () => {
  it('are the escape of special characters, and that at the start of a line', async () => {
    const { ranges } = await shaped({ compile: converting }, undefined, '- one [two]');
    expect(ranges).toEqual(
      expect.arrayContaining([
        ['\\[', { settings: ['text-to-markdown/escape'] }, false],
        ['\\-', { settings: ['text-to-markdown/escape-line-start'] }, false],
      ]),
    );
  });

  it('are none for a star that the compile escapes on its own', async () => {
    const { text, ranges } = await shaped({ compile: converting }, plainEscapes, 'one *two');
    expect(text).toContain('\\*');
    expect(ranges.filter(([held]) => held === '\\*')).toEqual([]);
  });
});

/** The empty lines alone, with what shaped them, under a title with spacing of its own. */
async function underTitle(isOn: boolean) {
  const { ranges } = await shaped({ format: titled(true) }, (model) => {
    model.format.paragraphSpacing = isOn;
    layoutIn(model).titleSpacing = { spaceAfter: 240 };
  });
  return ranges.filter(([held, by]) => /^\n+$/u.test(held) && by.layout === undefined);
}

describe('the settings that shaped the space between two paragraphs', () => {
  it('names the conversion of rich text, and bold text by its marks', async () => {
    const made = await shaped({ compile: converting }, undefined, '{\\b one}\\\ntwo');
    expect(between(made, '**one**\n\ntwo')).toContainEqual({
      settings: ['text-to-markdown/blank-line'],
    });
    expect(made.ranges).toContainEqual([
      '**one**',
      { settings: ['text-to-markdown/bold-and-italic'] },
      false,
    ]);
  });

  it("names the paragraph spacing, of a layout's formatting and of a style's own", async () => {
    const byLayout = await shaped({}, spaced, 'one\\\ntwo');
    expect(between(byLayout, 'one\n\ntwo')).toEqual(
      expect.arrayContaining([
        { settings: ['transformations/paragraph-spacing'] },
        {
          layout: 'L-TEXT',
          settings: ['section-layouts/override-formatting', 'section-layouts/text-spacing'],
        },
      ]),
    );
    const byStyle = await shaped(
      {},
      (model) => {
        spaced(model);
        styled('Marked', { spacing: { spaceAfter: 240 } })(model);
        layoutIn(model).styles = { text: { paragraph: 'Marked' } };
      },
      'one\\\ntwo',
    );
    expect(between(byStyle, 'one\n\n| two')).toContainEqual({
      style: 'Marked',
      settings: ['styles/paragraph-spacing'],
    });
    expect(byStyle.ranges).toContainEqual([
      '| one',
      { layout: 'L-TEXT', settings: ['section-layouts/text-style'] },
      true,
    ]);
    const byEditor = await shaped(
      {},
      ({ format }) => void (format.paragraphSpacing = true),
      '\\pard\\sa240 one\\\ntwo',
    );
    expect(between(byEditor, 'one\n\ntwo')).toContainEqual({
      settings: ['transformations/paragraph-spacing'],
    });
  });

  it("names a layout's spacing for text in the layout's own style, and not for text in another", async () => {
    const byLayout = {
      layout: 'L-TEXT',
      settings: ['section-layouts/override-formatting', 'section-layouts/text-spacing'],
    };
    const inLayouts = await shaped(
      {},
      (model) => {
        spaced(model);
        layoutIn(model).styles = { text: { paragraph: 'Marked' } };
      },
      'one\\\ntwo',
    );
    expect(between(inLayouts, 'one\n\n| two')).toContainEqual(byLayout);
    const text = '\\pard\\sa240 <$Scr_Ps::0>one\\\ntwo<!$Scr_Ps::0>';
    const inAnother = await shaped(
      { items: [{ id: 'A', title: 'A', text, styles: [STYLES.marked] }] },
      spaced,
    );
    const settings = between(inAnother, 'one\n\n| two');
    expect(settings).toContainEqual({ settings: ['transformations/paragraph-spacing'] });
    expect(settings).not.toContainEqual(byLayout);
  });

  it('names the paragraph spacing after a title, and nothing where it is off', async () => {
    expect(await underTitle(true)).toContainEqual([
      '\n\n\n\n',
      { settings: ['transformations/paragraph-spacing'] },
      false,
    ]);
    expect(await underTitle(false)).toEqual([]);
  });

  it('names the paragraph spacing under a subtitle that has its own', async () => {
    const items = [{ id: 'A', title: 'A', text: 'one', synopsis: 'short' }];
    const { ranges } = await shaped({ items }, (model) => {
      model.format.paragraphSpacing = true;
      model.format.includeSubtitles = true;
      Object.assign(layoutIn(model), {
        includeSynopsis: true,
        subtitleSpacing: { spaceAfter: 240 },
      });
    });
    const subtitles = ranges.filter(([, by]) =>
      by.settings.some((id) => id === 'section-layouts/subtitles'),
    );
    for (const [held] of subtitles) {
      expect(ranges).toContainEqual([
        held,
        { settings: ['transformations/paragraph-spacing'] },
        false,
      ]);
    }
    expect(subtitles.length).toBeGreaterThan(0);
  });

  it("names no spacing of the text where a layout's prefix runs into the paragraph", async () => {
    const made = await shaped(
      {},
      (model) => {
        spaced(model);
        Object.assign(layoutIn(model), {
          includeTitles: false,
          prefixLines: [[{ kind: 'text', text: 'See ' }]],
          prefixSpacing: { spaceAfter: 240 },
        });
      },
      'one\\\ntwo',
    );
    // The line after the first paragraph is the prefix's. The one after the second is the text's own.
    const settings = between(made, 'See one\n\ntwo').map((by) => by.settings);
    expect(settings).toEqual([
      ['transformations/paragraph-spacing'],
      ['transformations/paragraph-spacing'],
      ['section-layouts/override-formatting', 'section-layouts/text-spacing'],
    ]);
  });

  it("names the layout's blank line separator, and the words it sets in capitals", async () => {
    const { ranges } = await shaped(
      {},
      (model) => {
        layoutIn(model).blankLineSeparator = '***';
        layoutIn(model).uppercasedWords = 1;
      },
      'one\\\n\\\ntwo',
    );
    expect(ranges).toContainEqual([
      '***',
      { layout: 'L-TEXT', settings: ['separators/blank-line'] },
      false,
    ]);
    expect(ranges).toContainEqual([
      'ONE',
      { layout: 'L-TEXT', settings: ['section-layouts/uppercase-words'] },
      true,
    ]);
  });

  it('names what writes a list and a table, and sets them apart', async () => {
    const list = await shaped({}, converts, `one\\\n${NUMBERS}two`);
    expect(between(list, 'one\n\n1.')).toContainEqual({ settings: ['text-to-markdown/lists'] });
    expect(
      list.ranges.some(
        ([text, by]) => text.startsWith('1.') && by.settings[0] === 'text-to-markdown/lists',
      ),
    ).toBe(true);
    const table = await shaped({}, converts, `one\\\n${TABLE}two`);
    expect(between(table, 'one\n\n|')).toContainEqual({ settings: ['text-to-markdown/tables'] });
    expect(
      table.ranges.some(
        ([text, by]) => text.startsWith('|') && by.settings[0] === 'text-to-markdown/tables',
      ),
    ).toBe(true);
  });
});

describe('the settings that shaped the other parts of a section', () => {
  it('names the subtitles, the synopsis and the notes, and the styles of each', async () => {
    const { ranges } = await shaped(
      { items: [{ id: 'A', title: 'A', text: 'one', synopsis: 'short', notes: 'noted' }] },
      (model) => {
        model.format.includeSubtitles = true;
        Object.assign(layoutIn(model), {
          includeSynopsis: true,
          includeNotes: true,
          includeMetadata: true,
          styles: { synopsis: { paragraph: 'Marked' }, subtitles: { paragraph: 'Block Quote' } },
        });
        styled('Block Quote', { prefix: '' })(model);
        delete model.format.blockQuoteStyle;
      },
    );
    const settings = ranges.flatMap(([, by]) => by.settings);
    expect(settings).toEqual(
      expect.arrayContaining([
        'section-layouts/subtitles',
        'section-layouts/subtitles-style',
        'section-layouts/synopsis',
        'section-layouts/synopsis-style',
        'section-layouts/notes',
        'section-layouts/metadata',
      ]),
    );
  });

  it('names the setting of a link, of a link back to the item, and of a kept annotation', async () => {
    const { ranges } = await shaped(
      {
        items: [
          {
            id: 'A',
            title: 'A',
            text: `see ${linkTo('B', 'B')} \\{\\\\Scrv_annot \\\\text=x \\\\end_Scrv_annot\\}`,
          },
          { id: 'B', title: 'B', text: 'two' },
        ],
        format: titled(false),
      },
      ({ settings }) => {
        settings.text.convertLinks = true;
        settings.text.removeAnnotations = false;
        settings.backLinks = 'link';
      },
    );
    const settings = ranges.flatMap(([, by]) => by.settings);
    expect(settings).toContain('text-to-markdown/links');
    expect(settings).toContain('general-options/back-links');
    expect(settings).toContain('footnotes-comments/annotation-markers');
  });

  it('names a late suffix, after the subdocuments', async () => {
    const project = await fixtureProject({
      items: [
        { id: 'A', title: 'A', text: 'one', children: [{ id: 'B', title: 'B', text: 'two' }] },
      ],
      format: (format) => {
        layouts(format).heading.suffix = layouts(format).textSection.suffix!;
      },
    });
    const model = await readModel(project);
    for (const layout of model.format.layouts.values()) {
      layout.suffixAfterSubdocuments = true;
    }
    const { shapes, pieces } = await compiledPieces(model, { keepsShapers: true });
    expect(pieces.get('A')).toHaveLength(2);
    expect(shapes!.get('A')![1]).toContainEqual({
      start: 0,
      end: 3,
      by: expect.objectContaining({
        settings: ['section-layouts/suffix', 'section-layouts/suffix-after-subdocuments'],
      }),
    });
  });

  it('names the settings of a table of contents, in a compile to many files', async () => {
    const project = await fixtureProject({
      items: [
        { id: 'A', title: 'A', text: '<$toc>', custom: { targetfile: 'a.md' } },
        { id: 'B', title: 'B', text: 'two', custom: { targetfile: 'b.md' } },
      ],
      format: titled(false),
    });
    const { shapes } = await compiledPieces(await readModel(project), {
      keepsShapers: true,
      field: 'targetfile',
    });
    const settings = shapes!.get('A')![0]!.flatMap(({ by }) => by.settings);
    expect(settings).toContain('table-of-contents/depth');
  });
});
