import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { include, layouts, LINKS, linkTo, withTargetFile } from '../../test/compile-project.ts';
import { fixtureProject, separators } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { bare } from '../../test/round-trip.ts';
import { footnote } from '../../test/rtf-builder.ts';
import { readModel } from '../project/model.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { Hears } from './compile-context.ts';
import type { CompileXml } from './compile-xml.ts';
import type { Replacement } from './replacements.ts';
import type { Scrivx } from '../project/scrivx.ts';
import { withoutItems } from './document-places.ts';
import { WholeCompile } from './file-alone.ts';
import { compiledFiles } from './recompile.ts';
import type { UncompileOptions } from './recompile.ts';
import { TARGET_FILE_FIELD } from './target-file.ts';

/** Footnotes and links compile. */
function compile(settings: CompileXml): void {
  LINKS(settings);
  settings.projectSettings.options.removeFootnotes = false;
}

/** Three items, each in a file of its own, and the words of the second. */
const items = (text: string, more: Partial<ItemSpec> = {}, came: ItemSpec[] = []): ItemSpec[] => [
  { id: 'A', title: 'Alpha', text: `One${footnote('The first.')}`, custom: { targetfile: 'a.md' } },
  { id: 'B', title: 'Beta', text, custom: { targetfile: 'b.md' }, ...more },
  { id: 'C', title: 'Gamma', text: 'Three', custom: { targetfile: 'c.md' } },
  ...came,
];

const modelOf = async (held: ItemSpec[], fixture: Partial<FixtureOptions> = {}) =>
  await readModel(
    await fixtureProject({
      items: held,
      format: bare,
      scrivx: withTargetFile,
      compile,
      ...fixture,
    }),
  );

const files = (
  model: Awaited<ReturnType<typeof modelOf>>,
  onShared?: Hears,
  options: UncompileOptions = {},
) => compiledFiles(model, 'docs', TARGET_FILE_FIELD, { ...options, onShared });

/** The second file of a changed model: as the whole project compiles it, and as it compiles alone. */
async function both(
  last: Awaited<ReturnType<typeof modelOf>>,
  model: Awaited<ReturnType<typeof modelOf>>,
  options: UncompileOptions = {},
) {
  const compiles: typeof files = (each, hears) => files(each, hears, options);

  const name = 'docs/b.md';
  const whole = (await compiles(model)).find((file) => file.name === name)?.marked;
  return { whole, alone: await new WholeCompile(last, compiles).fileOf(model, name) };
}

/** Rows of the project's Replacements tab. */
const replaced = (...rows: Replacement[]): Partial<FixtureOptions> => ({
  compile: (settings) => {
    compile(settings);
    settings.projectSettings.replacements = rows;
  },
});

/** A text's marks, without the empty ones that any edit drops. */
const settled = (text: BoundText) => text.edit([{ start: 0, end: 0, text: '' }]).marks;

const NOTED = `Two${footnote('The second.')}`;

/** Title prefixes of the layouts: of the items inside another, and of those at the top. */
const prefixes =
  (text: string, top = ''): FixtureOptions['format'] =>
  (format) => {
    bare(format);
    const { textSection } = layouts(format);
    textSection.titles = { prefix: { text } };
    layouts(format).heading.titles = { prefix: { text: top } };
  };
const separated =
  (which: 'before' | 'after'): FixtureOptions['format'] =>
  (format) => {
    bare(format);
    const own = { type: 'Custom', text: '\n\n~ <$n> ~\n\n' };
    const chosen =
      which === 'after'
        ? { ...separators('Double'), afterOverride: { use: true, ...own } }
        : { ...separators('Custom'), before: own, between: own };
    format.separatorSettings = { folderSeparators: chosen, textSeparators: chosen };
  };
function typed(scrivx: Scrivx) {
  withTargetFile(scrivx);
  scrivx.sectionTypes.levels = {
    folders: ['T-HEADING'],
    containers: ['T-HEADING'],
    files: ['T-HEADING', 'T-HEADING', 'T-SECTION'],
  };
}

/** The front matter is the folder F. */
const matter: FixtureOptions['compile'] = (settings) => {
  compile(settings);
  settings.formats[0]!.frontAndBackMatter = { defaultFront: { add: true, folderId: 'F' } };
};

/** Each item takes its section type from its kind alone. */
function byKind(scrivx: Scrivx) {
  typed(scrivx);
  scrivx.sectionTypes.levels.files = ['T-SECTION'];
}

describe("a file's compile without the rest of the project", () => {
  it.each<[string, ItemSpec[], ItemSpec[]]>([
    ['new words', items('Two'), items('Two more')],
    ['another title', items('Two'), items('Two', { title: 'Delta Beta' })],
    [
      'new words under a title with a placeholder',
      items('Two', { title: 'Beta <$projecttitle>' }),
      items('Two more', { title: 'Beta <$projecttitle>' }),
    ],
    ['new words beside a footnote', items(NOTED), items(`${NOTED} more`)],
    [
      'words beside a link to another file',
      items(linkTo('C', 'see')),
      items(`${linkTo('C', 'see')} more`),
    ],
    [
      'an item of it that goes',
      items('Two', {}, [
        { id: 'D', title: 'Epsilon', text: 'Four', custom: { targetfile: 'b.md' } },
      ]),
      items('Two'),
    ],
    [
      'a new item in it',
      items('Two'),
      items('Two', {}, [
        { id: 'D', title: 'Epsilon', text: 'Four', custom: { targetfile: 'b.md' } },
      ]),
    ],
  ])('is the same as with it: %s', async (_, last, now) => {
    const { whole, alone } = await both(await modelOf(last), await modelOf(now));
    expect(alone!.text).toBe(whole!.text);
    expect(settled(alone!)).toEqual(settled(whole!));
  });

  it.each<[string, ItemSpec[], ItemSpec[]]>([
    ['a new footnote', items('Two'), items(NOTED)],
    ['a new link', items('Two'), items(linkTo('C', 'see'))],
    [
      'a link to an item whose new title another item has',
      items(linkTo('C', 'see')),
      items(linkTo('C', 'see')).with(2, { ...items('')[2]!, title: 'Alpha' }),
    ],
    ['a new placeholder', items('Two'), items('Two <$n>')],
    [
      'a counter that goes on from another file',
      items('<$n:x> and', {}).with(0, { ...items('')[0]!, text: '<$n:x>' }),
      items('<$n:x> or').with(0, { ...items('')[0]!, text: '<$n:x>' }),
    ],
    [
      'a title that another file has',
      items('Two').with(2, { ...items('')[2]!, title: 'Gamma Beta' }),
      items('Two', { title: 'Gamma Beta' }).with(2, { ...items('')[2]!, title: 'Gamma Beta' }),
    ],
    [
      'the text and the footnote of another file in it, by its title',
      items('Two <$include:Alpha>'),
      items('Two more <$include:Alpha>'),
    ],
    ['the text of another file in it', items(include('C')), items(`${include('C')} more`)],
    [
      'the text of another file with a footnote in it',
      items(include('A')),
      items(`${include('A')} more`),
    ],
    [
      'a new item with a footnote',
      items('Two'),
      items('Two', {}, [
        { id: 'D', title: 'Epsilon', text: NOTED, custom: { targetfile: 'b.md' } },
      ]),
    ],
  ])('is none where the rest can change it: %s', async (_, last, now) => {
    expect((await both(await modelOf(last), await modelOf(now))).alone).toBeUndefined();
  });

  it('is none where an item of another file no longer compiles', async () => {
    const last = await modelOf(items(NOTED));
    const { whole, alone } = await both(last, withoutItems(last, new Set(['A'])));
    expect(whole!.text).toContain('[^cf1]');
    expect(alone).toBeUndefined();
  });

  it('is none for a file that the last commit does not have', async () => {
    const last = await modelOf(items('Two'));
    expect(await new WholeCompile(last, files).fileOf(last, 'docs/none.md')).toBeUndefined();
  });

  describe('and the settings of the project', () => {
    const TWO: ItemSpec[] = [
      {
        id: 'A',
        title: 'Alpha',
        text: 'One',
        custom: { targetfile: 'a.md' },
        children: [{ id: 'A2', title: 'More', text: 'Two', custom: { targetfile: 'a.md' } }],
      },
      { id: 'B', title: 'Beta', text: 'Three', custom: { targetfile: 'b.md' } },
    ];
    const NEW: ItemSpec = { id: 'N', title: 'New', text: 'Four', custom: { targetfile: 'b.md' } };
    const CAME: ItemSpec[] = [TWO[0]!, { ...TWO[1]!, children: [NEW] }];
    it.each<[string, Partial<FixtureOptions>]>([
      ['a counter in a layout', { format: prefixes('Part <$n>: ') }],
      ['a hierarchical number', { format: prefixes('<$hn> ') }],
      ['the number of documents', { format: prefixes('<$doccount> ') }],
      ['the place of a document', { format: prefixes('<$position> ') }],
      ['the text of another document', { format: prefixes('<$include:Alpha> ') }],
      [
        'a counter that a replacement writes',
        { format: prefixes('Pt '), ...replaced({ replace: 'Pt', with: 'Part <$n>' }) },
      ],
    ])('is none for a new item where the settings hold %s', async (_, fixture) => {
      const options = { scrivx: typed, ...fixture };
      const [last, now] = [await modelOf(TWO, options), await modelOf(CAME, options)];
      const { whole, alone } = await both(last, now);
      expect(whole!.text).toMatch(/^#+ (Part 2|2\.1|4|1|Alpha):? New$/m);
      expect(alone).toBeUndefined();
    });

    it.each(['before', 'after'] as const)(
      'is none for a new item where a separator %s a section holds a counter',
      async (which) => {
        const options = { scrivx: typed, format: separated(which) };
        const [last, now] = [await modelOf(TWO, options), await modelOf(CAME, options)];
        const { whole, alone } = await both(last, now);
        expect(whole!.text).toContain('~ 2 ~\n\n\n## New');
        expect(alone).toBeUndefined();
      },
    );

    it('is the same for a new item where the settings hold only what is of the item', async () => {
      const options = { scrivx: typed, format: prefixes('<$title>: ', '<$label> ') };
      const [last, now] = [await modelOf(TWO, options), await modelOf(CAME, options)];
      const { whole, alone } = await both(last, now);
      expect(alone!.text).toBe(whole!.text);
    });

    it('is the same for a new item in the compile group', async () => {
      const options: UncompileOptions = { group: { kind: 'container', id: 'B' } };
      const last = await modelOf(CAME, { scrivx: typed });
      const came = { id: 'N2', title: 'Newer', text: 'Five', custom: { targetfile: 'b.md' } };
      const now = [TWO[0]!, { ...TWO[1]!, children: [NEW, came] }];
      const { whole, alone } = await both(last, await modelOf(now, { scrivx: typed }), options);
      expect(whole!.text).toContain('Five');
      expect(alone!.text).toBe(whole!.text);
    });

    it('is the same for a new item in the front matter', async () => {
      const front: ItemSpec = {
        id: 'F',
        title: 'Front',
        type: 'Folder',
        include: false,
        children: TWO.slice(1),
      };
      const last = await modelOf([TWO[0]!, front], { compile: matter });
      const now = await modelOf([TWO[0]!, { ...front, children: CAME.slice(1) }], {
        compile: matter,
      });
      const { whole, alone } = await both(last, now);
      expect(alone!.text).toBe(whole!.text);
    });

    it('is none where an item becomes a container, whose layout has a counter', async () => {
      const options = { scrivx: byKind, format: prefixes('', 'Ch <$n>: ') };
      const { alone } = await both(await modelOf(TWO, options), await modelOf(CAME, options));
      expect(alone).toBeUndefined();
    });

    it('is the same where the items of two files take turns in the binder', async () => {
      const [a, b] = [TWO[0]!, TWO[1]!];
      const last = { id: 'C', title: 'Beta two', text: 'Six', custom: { targetfile: 'b.md' } };
      const { whole, alone } = await both(
        await modelOf([b, a, last], { scrivx: typed }),
        await modelOf([CAME[1]!, a, last], { scrivx: typed }),
      );
      expect(alone!.text).toBe(whole!.text);
    });

    it('takes in what an item with no text of a shared file writes now', async () => {
      const empty = { id: 'E', custom: { targetfile: 'b.md' } };
      const { whole, alone } = await both(
        await modelOf([...TWO, empty]),
        await modelOf([...TWO, { ...empty, text: 'Now words' }]),
      );
      expect(whole!.text).toContain('Now words');
      expect(alone!.text).toBe(whole!.text);
    });

    it('is the same where the items before a footnote stand after it now', async () => {
      const [a, ...rest] = items(NOTED);
      const { whole, alone } = await both(
        await modelOf([a!, ...rest]),
        await modelOf([...rest, a!]),
      );
      expect(alone!.text).toBe(whole!.text);
    });

    it('is none where an item of another file comes in this one', async () => {
      const other = { id: 'C', title: 'Gamma', text: 'Six', custom: { targetfile: 'c.md' } };
      const moved = { ...other, custom: { targetfile: 'b.md' } };
      const { alone } = await both(await modelOf([...TWO, other]), await modelOf([...TWO, moved]));
      expect(alone).toBeUndefined();
    });

    it('is none where an item of another file has another title', async () => {
      const last = await modelOf(TWO);
      const { alone } = await both(
        last,
        await modelOf([{ ...TWO[0]!, title: 'Other' }, ...TWO.slice(1)]),
      );
      expect(alone).toBeUndefined();
    });
  });
});
