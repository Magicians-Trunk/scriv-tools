import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import type { Scrivx } from '../project/scrivx.ts';
import { fixtureFiles, fixtureProject, separators } from '../../test/fixture.ts';
import { readText } from './compile.ts';
import { compileOrder } from './compile-contents.ts';
import type { CompileWarning } from './compile-contents.ts';
import type { CompileXml, ContentFilter } from './compile-xml.ts';
import { readDocumentText } from '../document/document.ts';
import { readModel } from '../project/model.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import type { Scrformat } from './scrformat.ts';
import type { LayoutInclude } from './scrformat-layouts.ts';
import { settingLabel } from './register/setting-stop.ts';
import {
  compileProject,
  ITEMS,
  compile,
  layouts,
  mmd,
  assigned,
  filtered,
} from '../../test/compile-project.ts';

/** A folder outside the Draft holding one document, for a format to add as front or back matter. */
const matterFolder = (id: string, text: string): ItemSpec => ({
  id,
  type: 'Folder',
  title: id,
  children: [{ id: `${id}-T`, text }],
});

/** The compile, with front matter added and back matter set, added or not. */
const withBack = (add: boolean) =>
  compile({
    topLevel: [matterFolder('FM', 'front text'), matterFolder('BM', 'back text')],
    compile: (settings) => {
      settings.formats[0]!.frontAndBackMatter = {
        defaultFront: { add: true, folderId: 'FM' },
        defaultBack: { add, folderId: 'BM' },
      };
    },
  });

/** The compile set to this scope. */
const scope = (chosen: string) => (settings: CompileXml) =>
  void (settings.projectSettings.content!.scope = chosen);

/** The text sections with no prefix or suffix, and their layout's own single return between them. */
function untitledSingleReturns(format: Scrformat): void {
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
  textSection.separators = { useDefault: false, ...separators('Single') };
}

/** Two texts, of which the first ends in empty lines. */
const emptyEnd = (lines: number): ItemSpec[] => [
  { id: 'A', title: 'A', text: `a${'\\\n'.repeat(lines)}` },
  { id: 'B', title: 'B', text: 'b' },
];

describe('compileProject', () => {
  it('compiles the Draft folder with section layouts, separators, placeholders and metadata', async () => {
    expect(await compile()).toBe(
      '---\ntitle: Fixture  \nauthor: Ada\n---\n\n' +
        '[Part]' +
        '\n\n::: {file="intro.md"}\n\nHello "world" --- fine... -- it\'s\n\n:::' +
        '\n\n::: {file=""}\n\n# First line\nmore\n\n:::',
    );
  });

  it('writes MultiMarkdown metadata without Pandoc syntax, and leaves out empty values', async () => {
    const output = await compile(
      { format: (format) => void (mmd(format).usePandocSyntax = false) },
      '',
    );
    expect(output.startsWith('Title: Fixture  \nAuthor:\n\n[Part]')).toBe(true);
  });

  it('adds a first document called Metadata to the metadata block, verbatim', async () => {
    const items: ItemSpec[] = [
      { id: 'M', title: 'Meta-data', text: 'Subject:\\tab <$projecttitle>  \\\nKeywords: k\\\n' },
      ...ITEMS,
    ];
    const output = await compile({
      items,
      format: (format) => {
        mmd(format).usePandocSyntax = false;
        mmd(format).metadata.push({ key: 'Last', value: 'l' });
      },
    });
    expect(output).toMatch(
      /^Title: Fixture {2}\nAuthor: Ada {2}\nSubject:\tFixture {2}\nKeywords: k\nLast: l\n\n\[Part\]/,
    );
    await expect(() =>
      compile({
        items,
        format: (format) => void (mmd(format).metadata = [{ key: 'Only', value: 'o' }]),
      }),
    ).rejects.toThrow(
      `Unsupported: ${settingLabel('metadata/metadata-document')}: a metadata document with a format that leaves out project metadata. Give the format a place for project metadata, with \`scriv-tools format set --project-metadata yes\``,
    );
  });

  it('writes no metadata block when there is no metadata', async () => {
    const output = await compile({
      format: (format) => void (mmd(format).metadata = []),
    });
    expect(output.startsWith('[Part]')).toBe(true);
  });

  it('evaluates a placeholder that a replacement writes into a metadata value', async () => {
    const output = await compile({
      format: (format) => void mmd(format).metadata.unshift({ key: 'Base', value: 'name \\<$x>' }),
      compile: ({ projectSettings }) => {
        projectSettings.replacements = [{ replace: 'name', with: '<$projecttitle>' }];
      },
    });
    expect(output).toContain('---\nbase: Fixture <$x>  \ntitle: Fixture  \n');
  });

  it('places format metadata around the project metadata, and keeps smart punctuation when asked', async () => {
    const output = await compile({
      format: (format) => {
        mmd(format).metadata.unshift({ key: 'Base', value: '1' });
        format.transformations!.removeSmartPunctuation = false;
      },
    });
    expect(output).toContain('---\nbase: 1  \ntitle: Fixture  \n');
    expect(output).toContain('Hello “world” — fine… – it’s');
  });

  it("uses a layout's own separators, and separates no item that writes nothing", async () => {
    const output = await compile({
      format: (format) => {
        layouts(format).textSection.separators = { useDefault: false, ...separators('Single') };
      },
      compile: (settings) => void (assigned(settings)[0]!.layoutId = 'AS-IS'),
    });
    expect(output).toContain('---\n\n::: {file="intro.md"}');
    expect(output).toContain(':::  \n::: {file=""}');
  });

  it.each([
    [1, 'a\n\nb'],
    [2, 'a\n\n\nb'],
  ])('writes one line break for a single return after %i empty lines', async (lines, text) => {
    const items = emptyEnd(lines);
    const texts = await compile({
      items,
      format: (format) => void (format.separatorSettings.textSeparators = separators('Single')),
      compile: (settings) => void (assigned(settings)[1]!.layoutId = 'AS-IS'),
    });
    expect(texts).toContain(text);
    expect(await compile({ items, format: untitledSingleReturns })).toContain(text);
    const folders = await compile({
      items: items.map((item) => ({ ...item, type: 'Folder' as const })),
      format: (format) => void (format.separatorSettings.folderSeparators = separators('Single')),
      compile: (settings) => void (assigned(settings)[0]!.layoutId = 'AS-IS'),
    });
    expect(folders).toContain(text);
  });

  it('separates a folder after a section with the folder defaults', async () => {
    const output = await compileProject(
      await fixtureProject({
        items: [
          { id: 'A', title: 'A', text: 'a' },
          { id: 'B', type: 'Folder', title: 'B' },
        ],
      }),
    );
    expect(output.endsWith(':::\n\n[B]')).toBe(true);
  });

  it('gives subdocuments the section type their ancestor chose for them, unless set by hand', async () => {
    const output = await compile({
      items: [
        {
          id: 'P',
          type: 'Folder',
          title: 'P',
          childSection: 'T-HEADING',
          children: [
            { id: 'C', title: 'C', text: 'c', children: [{ id: 'G', title: 'G', text: 'g' }] },
            { id: 'O', title: 'O', text: 'o', section: 'T-SECTION' },
          ],
        },
      ],
    });
    expect(output).toContain('[C]\nc');
    expect(output).toContain('[G]\ng');
    expect(output).toContain('::: {file=""}\n\no\n\n:::');
  });

  it('uses the section type chosen by hand, and the deepest level for deeper items', async () => {
    const output = await compile({
      items: [
        { id: 'A', title: 'A', section: 'T-HEADING', text: 'a' },
        {
          id: 'B',
          type: 'Folder',
          title: 'B',
          children: [{ id: 'C', type: 'Folder', title: 'C' }],
        },
      ],
    });
    expect(output).toContain('---\n\n[A]\na\n\n[B]\n\n[C]');
  });

  it('separates no item whose section type has no default and that has no text', async () => {
    const output = await compile({
      items: [
        { id: 'A', type: 'Folder', title: 'A' },
        { id: 'B', type: 'Folder', title: 'B' },
        { id: 'C', title: 'C', text: 'c' },
      ],
      scrivx: (scrivx) => void (scrivx.sectionTypes.levels.folders = []),
    });
    expect(output).toBe('---\ntitle: Fixture  \nauthor: Ada\n---\n\n::: {file=""}\n\nc\n\n:::');
  });

  it('compiles included items when no scope is set, and gives text with children its own type', async () => {
    const output = await compile({
      items: [{ id: 'A', title: 'A', text: 'a', children: [{ id: 'B', title: 'B', text: 'b' }] }],
      compile: (settings) => {
        delete settings.projectSettings.content!.scope;
      },
      scrivx: (scrivx) => void (scrivx.sectionTypes.levels.containers = ['T-HEADING']),
    });
    expect(output).toContain('---\n\n[A]\na\n\n::: {file=""}\n\nb\n\n:::');
  });

  it('honours the Excluded and All scopes', async () => {
    const excluded = await compile({ compile: scope('Excluded') });
    expect(excluded).toContain('---\n\n::: {file=""}\n\n\n\n:::');
    const all = await compile({ compile: scope('All') });
    expect(all.match(/::: \{/g)).toHaveLength(3);
  });

  it('keeps only what a filter matches, by label, status, collection or value', async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'A', text: 'first text', label: '1', status: '2' },
      { id: 'B', title: 'B', text: 'second text' },
    ];
    const only = (filter: ContentFilter) => compile({ items, compile: filtered(filter) });
    const label = await only({ state: 'On', exclude: false, type: 'Label', label: '1' });
    expect(label).toContain('first text');
    expect(label).not.toContain('second text');
    const status = await only({ state: 'On', exclude: false, type: 'Status', status: '2' });
    expect(status).not.toContain('second text');
    const outOfIt = await only({ state: 'On', exclude: true, type: 'Label', label: '1' });
    expect(outOfIt).not.toContain('first text');
    expect(outOfIt).toContain('second text');
  });

  it('filters by the items a collection lists, and finds none in one it does not have', async () => {
    const items: ItemSpec[] = [
      { id: 'A', title: 'A', text: 'first text' },
      { id: 'B', title: 'B', text: 'second text' },
    ];
    const held = {
      type: 'Arbitrary',
      id: 'C1',
      color: [0, 0, 0],
      title: 'Picked',
      binderIds: ['A'],
    };
    const options = (collectionId: string) => ({
      items,
      scrivx: (scrivx: Scrivx) => void scrivx.collections.push(held),
      compile: filtered({ state: 'On', exclude: false, type: 'Collection', collectionId }),
    });
    expect(await compile(options('C1'))).not.toContain('second text');
    expect(await compile(options('C1'))).toContain('first text');
    expect(await compile(options('NONE'))).not.toContain('first text');
  });

  it('compiles the included items of items it leaves out, by include or by filter', async () => {
    const items: ItemSpec[] = [
      {
        id: 'F',
        type: 'Folder',
        title: 'F',
        include: false,
        children: [{ id: 'X', text: 'kept x' }],
      },
      {
        id: 'G',
        text: 'gone g',
        status: '2',
        custom: { platform: '0' },
        children: [{ id: 'Y', text: 'kept y', custom: { platform: '1' } }],
      },
    ];
    for (const filter of [
      { state: 'On', exclude: true, type: 'Custom', metadataFilterId: 'platform', metadataId: '0' },
      { state: 'On', exclude: true, type: 'Status', status: '2' },
    ]) {
      const output = await compile({
        items,
        compile: (settings) => void (settings.projectSettings.content!.filter = filter),
      });
      expect(output).toContain('kept x');
      expect(output).toContain('kept y');
      expect(output).not.toContain('gone g');
    }
  });

  it("adds a file type's own front matter in place of the default", async () => {
    const output = await compile({
      topLevel: [
        { id: 'FM', type: 'Folder', title: 'FM', children: [{ id: 'T', text: 'front text' }] },
        {
          id: 'OTHER',
          type: 'Folder',
          title: 'Other',
          children: [{ id: 'O', text: 'other text' }],
        },
      ],
      compile: (settings) => {
        settings.formats[0]!.frontAndBackMatter = {
          defaultFront: { add: true, folderId: 'OTHER' },
          perFileType: { mmd: { front: { add: true, lock: true, folderId: 'FM' } } },
        };
      },
    });
    expect(output).toContain('front text');
    expect(output).not.toContain('other text');
  });

  it("adds the format's back matter after the Draft, and only when it is added", async () => {
    const output = await withBack(true);
    expect(output).toContain('---\n\n::: {file=""}\n\nfront text\n\n:::\n\n[Part]');
    expect(output.trimEnd().endsWith('more\n\n:::\n\n::: {file=""}\n\nback text\n\n:::')).toBe(
      true,
    );
    expect(await withBack(false)).not.toContain('back text');
  });

  it('adds a matter folder that sits inside another folder outside the Draft', async () => {
    const output = await compile({
      topLevel: [{ ...matterFolder('SETS', 'set text'), children: [matterFolder('BM', 'back')] }],
      compile: (settings) => {
        settings.formats[0]!.frontAndBackMatter = {
          defaultFront: { folderId: '' },
          defaultBack: { add: true, folderId: 'BM' },
        };
      },
    });
    expect(output.trimEnd().endsWith('::: {file=""}\n\nback\n\n:::')).toBe(true);
    expect(output).not.toContain('set text');
  });

  it.each([
    ['front', { defaultFront: { add: true, folderId: 'PART' } }, ['Hello', '[Part]', 'more']],
    [
      'back',
      { defaultFront: { folderId: '' }, defaultBack: { add: true, folderId: 'PART' } },
      ['[Part]', 'more', 'Hello'],
    ],
  ])(
    'moves a %s matter folder inside the Draft to the matter, warning',
    async (kind, set, order) => {
      const warnings: CompileWarning[] = [];
      const { dir: fixture, files } = fixtureFiles({
        items: ITEMS,
        compile: (settings) => void (settings.formats[0]!.frontAndBackMatter = set),
      });
      const output = await compileProject(await openInMemory(fixture, files), {
        onWarning: (w) => warnings.push(w),
      });
      expect(output.split('Hello')).toHaveLength(2);
      const at = order.map((text) => output.indexOf(text));
      expect(at).toEqual(at.toSorted((a, b) => a - b));
      expect(warnings).toEqual([
        {
          message: `The ${kind} matter folder "Part" is inside the Draft folder. Its items move to the ${kind} matter, and do not compile in their place in the Draft.`,
          item: 'PART',
        },
      ]);
    },
  );

  it('evaluates title, custom, project and author placeholders, and honours escapes', async () => {
    const project = await fixtureProject({
      items: [
        {
          id: 'P',
          title: 'Page',
          text:
            '<$title> <$custom:TargetFile> <$custom:Missing> <$projectname> <$abbr_projecttitle> ' +
            '<$fullname> <$name> \\\\<$date>',
          custom: { targetfile: 't.md' },
        },
      ],
      compile: ({ projectSettings: { metadata } }) => {
        metadata!.projectTitle = '';
        metadata!.abbreviatedTitle = '';
        metadata!.authors = [{ name: 'Ann' }, { name: 'Bo' }];
      },
    });
    expect(
      await readText(await readModel(project), findItem(indexBinder(project.binder), 'P')),
    ).toBe('Page t.md  Fixture Fixture Ann Ann <$date>');
  });
});

/** The Text Section layout, including these parts. */
const includeLayout = (include: LayoutInclude) => (format: Scrformat) =>
  void (layouts(format).textSection.include = include);

function subtitledMetadata(format: Scrformat) {
  includeLayout({ titles: true, metadata: true, text: true, synopses: true })(format);
  format.formattingOptions!.includeSubtitles = true;
}

/** The fixture's custom fields that hold text, without its list field. */
function textFields(scrivx: Scrivx) {
  scrivx.customFields = scrivx.customFields.filter(({ type }) => type === 'Text');
}

/** The fixture's text fields, and the keywords harbour and tide, with ebb filed under tide. */
function keywordLists(scrivx: Scrivx) {
  textFields(scrivx);
  const color = [0, 0, 0];
  scrivx.keywords = [
    { id: '0', title: 'harbour', color, children: [] },
    {
      id: '1',
      title: 'tide',
      color,
      children: [{ id: '2', title: 'ebb', color, children: [] }],
    },
  ];
}

/** The compile of one item with these keywords, in a layout with its metadata. */
const keywordsCompile = (keywords: string[]) =>
  compile({
    format: includeLayout({ metadata: true, text: true }),
    scrivx: keywordLists,
    items: [{ id: 'A', title: 'A', text: 'a', keywords, custom: { targetfile: 'a.md' } }],
  });

function emptyPrefixAfterTitle(format: Scrformat) {
  const { textSection } = layouts(format);
  textSection.include = { titles: true };
  textSection.prefix = { afterTitle: true, document: readDocumentText('') };
}

const printed = async (custom: Record<string, string>) =>
  compileProject(
    await fixtureProject({ items: [{ id: 'D', title: 'D', text: '<$custom:Place>', custom }] }),
  );

describe('a list field in a placeholder', () => {
  it('prints its option, or the name for none', async () => {
    expect(await printed({ place: '1' })).toContain('Renderer');
    expect(await printed({})).toContain('Unassigned');
  });
});

describe("the Draft folder's own text", () => {
  // As Scrivener 3.5.2 compiled the sitting's q3 project, whose Draft folder has text.
  it('never compiles, even with Include text of containing group on', async () => {
    const output = await compile({
      items: [{ id: 'A', text: 'In the Draft' }],
      draftText: 'Draft text',
      compile: (settings) => void (settings.projectSettings.content!.includeGroupText = true),
    });
    expect(output).toContain('In the Draft');
    expect(output).not.toContain('Draft text');
  });
});

describe('layout parts', () => {
  // As Scrivener 3.5.2 compiled the sitting's q1 and q4 projects.
  it("writes each custom text field an item has a value in, after the item's label", async () => {
    const output = await compile({
      format: includeLayout({ metadata: true, text: true }),
      scrivx: textFields,
    });
    expect(output).toContain('\tLabel:\tNo Label\n\tTargetFile:\tintro.md\n\nHello');
    expect(output).toContain('\tLabel:\tNo Label\n\n# First line');
  });

  it('writes the metadata with no subtitle, before the subtitled parts', async () => {
    expect(await compile({ format: subtitledMetadata, scrivx: textFields })).toContain(
      '\tTargetFile:\tintro.md\n\n**Text**  \nHello',
    );
  });

  // As Scrivener 3.5.2 compiled the owner's sample of 2026-12-11.
  it("writes the item's keywords after its label, joined by a comma, before its custom fields", async () => {
    expect(await keywordsCompile(['0', '1'])).toContain(
      '\tLabel:\tNo Label\n\tKeywords:\tharbour, tide\n\tTargetFile:\ta.md\n\na',
    );
  });

  // Only some items have a line of keywords, as Scrivener 3.5.2 compiled the keywords fixture.
  it('writes no keywords line for an item with no keywords', async () => {
    expect(await keywordsCompile([])).toContain('\tLabel:\tNo Label\n\tTargetFile:\ta.md\n\na');
  });

  it('leaves out a keyword that the project does not list', async () => {
    expect(await keywordsCompile(['0', 'GONE'])).toContain('\tKeywords:\tharbour\n');
  });

  // As Scrivener 3.5.2 compiled the keywords fixture.
  it("writes the keywords in the item's own order, and a filed keyword by its own title", async () => {
    expect(await keywordsCompile(['1', '0'])).toContain('\tKeywords:\ttide, harbour\n');
    expect(await keywordsCompile(['2'])).toContain('\tKeywords:\tebb\n');
  });

  it('writes a title with nothing after it when the prefix after the title is empty', async () => {
    expect(
      await compile({ format: emptyPrefixAfterTitle, items: [{ id: 'A', title: 'A', text: 'a' }] }),
    ).toContain('---\n\n# A\n\n:::');
  });
});

describe('read', () => {
  it('ends a document with its footnotes, its links to documents left out as plain text', async () => {
    const project = await fixtureProject({
      items: [
        {
          id: 'A',
          title: 'A',
          text: 'Note\\{\\\\Scrv_fn= the note \\\\end_Scrv_fn\\} and {\\field{\\*\\fldinst HYPERLINK "scrivlnk://B"}{\\fldrslt link}}',
        },
        { id: 'B', title: 'Target' },
      ],
      compile: ({ projectSettings: { options } }) => {
        delete options.removeFootnotes;
        options.convertLinksToMmd = true;
      },
    });
    expect(
      await readText(await readModel(project), findItem(indexBinder(project.binder), 'A')),
    ).toBe('Note[^cf1] and link\n\n[^cf1]: the note');
  });
});

describe('the order a compile takes its items in', () => {
  it('lists every item it takes, a PDF too, but no Metadata document and nothing left out', async () => {
    const items: ItemSpec[] = [
      { id: 'M', title: 'Metadata', text: 'Subject: s' },
      ...ITEMS,
      { id: 'P', type: 'PDF', title: 'Spec' },
    ];
    const model = await readModel(await fixtureProject({ items }));
    expect((await compileOrder(model)).map(({ id }) => id)).toEqual([
      'PART',
      'INTRO',
      'UNTITLED',
      'P',
    ]);
    const plain = await readModel(await fixtureProject({ items: ITEMS }));
    expect((await compileOrder(plain)).map(({ id }) => id)).toEqual(['PART', 'INTRO', 'UNTITLED']);
  });

  it('moves a matter folder inside the Draft to the matter, as the compile does', async () => {
    const { dir: fixture, files } = fixtureFiles({
      items: ITEMS,
      compile: (settings) =>
        void (settings.formats[0]!.frontAndBackMatter = {
          defaultFront: { add: true, folderId: 'PART' },
        }),
    });
    const model = await readModel(await openInMemory(fixture, files));
    expect((await compileOrder(model)).map(({ id }) => id)).toEqual(['INTRO', 'PART', 'UNTITLED']);
  });
});
