import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { footnote } from '../../test/rtf-builder.ts';
import { compileFiles, itemPages } from './compile-files.ts';
import { targetFileField } from './target-file.ts';
import { readDocumentText } from '../document/document.ts';
import { compileModel, readText } from './compile.ts';
import type { ContentsChoices } from './table-of-contents.ts';
import type { CompileXml } from './compile-xml.ts';
import { readModel } from '../project/model.ts';
import { flatten } from '../project/project.ts';
import { settingLabel } from './register/setting-stop.ts';

/** The name and pane of the setting that a stop on a `<$toc>` with other text gives. */
const CONTENTS = settingLabel('table-of-contents/contents');
import type { ScrivenerModel } from '../project/model.ts';
import type { Scrformat } from './scrformat.ts';
import {
  compile,
  layouts,
  LINKS,
  mmd,
  multiMarkdown,
  named,
  titled,
} from '../../test/compile-project.ts';

/** The project's Table of Contents settings, changed by `change`. */
const contents =
  (change: (toc: NonNullable<CompileXml['projectSettings']['options']['ebook']>['toc']) => void) =>
  (settings: CompileXml) =>
    change(settings.projectSettings.options.ebook!.toc);

/** Titled headings with hashes that do not close, in MultiMarkdown's syntax. */
const headed = multiMarkdown(titled(false));

/** Titled headings, in Pandoc's syntax. */
function pandoc(format: Scrformat) {
  titled(false)(format);
  mmd(format).usePandocSyntax = true;
}

/** Headings for folders, and none for text sections. */
function untitledText(format: Scrformat) {
  headed(format);
  layouts(format).textSection.include = { text: true };
}

/** The settings of a table of contents called this. */
const titledAs = (title: string) => contents((toc) => void (toc.html.title = title));

/** Settings that keep the footnotes. */
function keepsNotes(settings: CompileXml) {
  delete settings.projectSettings.options.removeFootnotes;
}

/** Compile settings that keep the footnotes, with Generate HTML table of contents off. */
function notesAndNoList(settings: CompileXml) {
  keepsNotes(settings);
  contents((toc) => void (toc.html.generate = false))(settings);
}

/** A format whose metadata holds a table of contents. */
function listsInMetadata(format: Scrformat) {
  mmd(format).metadata = [{ key: 'K', value: '<$toc>' }];
}

/** Sections that a table of contents ends, after their subdocuments. */
function endsSections(format: Scrformat) {
  untitledText(format);
  layouts(format).textSection.suffix = {
    afterSubdocs: true,
    document: readDocumentText('<$toc>'),
  };
}

/** A format whose Document suffix is a table of contents. */
function endsWithList(format: Scrformat) {
  untitledText(format);
  delete layouts(format).textSection.suffix;
  format.pageLayout = { ...format.pageLayout, documentSuffix: '<$toc>' };
}

/** Headings, with the entries of folders hidden from the table of contents. */
function hidesFolders(format: Scrformat) {
  headed(format);
  layouts(format).heading.hideInToc = true;
}

/** A contents page, then a part with a chapter, which holds a section. */
const BOOK: ItemSpec[] = [
  { id: 'TOC', title: 'Contents', text: '<$toc>' },
  {
    id: 'PART',
    type: 'Folder',
    title: 'Part One',
    children: [
      { id: 'CH', title: 'Chapter', text: 'text', children: [{ id: 'SEC', title: 'Section' }] },
    ],
  },
];

/** No Table of Contents settings, as in a project that has none. */
function none(settings: CompileXml) {
  delete settings.projectSettings.options.ebook;
}

/** Titles run into the text. */
function runIn(format: Scrformat) {
  headed(format);
  layouts(format).heading.titles = { runInHead: true };
}

/** Untitled text sections with nothing of the layout's around them. */
function bareText(format: Scrformat) {
  untitledText(format);
  const { textSection } = layouts(format);
  delete textSection.prefix;
  delete textSection.suffix;
}

/** The choices of a compile whose table of contents lists pages. */
const PAGES: Partial<ContentsChoices> = { list: 'Pages' };

/** A compile to one file of `items`, its table of contents as `choices` say. */
const compileWith = async (items: ItemSpec[], choices: Partial<ContentsChoices>) =>
  await compileModel(await readModel(await fixtureProject({ items, format: headed })), {
    contents: choices,
  });

/** A compile's text, the placeholders it says stay as written, and the settings it warns of. */
async function told(project: Parameters<typeof fixtureProject>[0]) {
  const leftAsWritten: string[] = [];
  const settings: unknown[] = [];
  const output = await compileModel(await readModel(await fixtureProject(project)), {
    onLeftAsWritten: (placeholder) => void leftAsWritten.push(placeholder),
    onWarning: ({ setting }) => void settings.push(setting?.id),
  });
  return { text: output, leftAsWritten, settings };
}

/** What each file a compile of `items` writes, by name, its table of contents as `choices` say. */
async function files(
  items: ItemSpec[],
  format = headed,
  choices = PAGES,
  settings?: (compile: CompileXml) => void,
) {
  const model = await readModel(await fixtureProject({ items, format, compile: settings }));
  const { files: written } = await compileFiles(model, 'targetfile', { contents: choices });
  return new Map(written.map(({ name, text }) => [name, text]));
}

describe('a table of contents in a compile to one file', () => {
  it('lists each heading at its place, nested by level, each linked to its heading', async () => {
    expect(await compile({ items: BOOK, format: headed })).toContain(
      '# Contents\n\n* [Contents][]\n* [Part One][]\n    * [Chapter][]\n        * [Section][]\n',
    );
  });

  it('writes the list at each <$toc>', async () => {
    const items = [...BOOK, { id: 'END', title: 'Index', text: '<$toc>' }];
    const output = await compile({ items, format: headed });
    expect(output.split('* [Section][]')).toHaveLength(3);
  });

  it("links to GitHub's anchors when the format writes Pandoc's syntax", async () => {
    expect(await compile({ items: BOOK, format: pandoc })).toContain(
      '* [Part One](#part-one)\n    * [Chapter](#chapter)\n',
    );
  });

  it('takes in the heading levels that Contents Depth sets', async () => {
    const shallow = contents((toc) => void (toc.pandocDepth = 2));
    const output = await compile({ items: BOOK, format: headed, compile: shallow });
    expect(output).toContain('    * [Chapter][]\n');
    expect(output).not.toContain('* [Section]');
  });

  it('writes nothing for <$toc> with Generate HTML table of contents off, beside other text too', async () => {
    const off = contents((toc) => void (toc.html.generate = false));
    const { text: output, leftAsWritten } = await told({
      items: [...BOOK, { id: 'END', title: 'Index', text: 'See <$toc>here.' }],
      format: headed,
      compile: off,
    });
    expect(output).toContain('# Contents\n\n\n');
    expect(output).toContain('See here.');
    expect(output).not.toContain('toc');
    expect(leftAsWritten).toEqual([]);
  });

  it.each([
    { place: 'a footnote', items: [{ id: 'A', title: 'A', text: `x${footnote('<$toc>')}` }] },
    { place: 'the metadata', format: listsInMetadata },
    { place: 'the suffix of a layout', format: endsSections },
    { place: 'the Document suffix', format: endsWithList },
  ])('writes nothing for <$toc> in $place with it off', async ({ items, format }) => {
    const written = await told({
      items: items ?? [{ id: 'A', title: 'A', text: 'x' }],
      format: format ?? headed,
      compile: notesAndNoList,
    });
    expect(written.text).toContain('x');
    expect(written.text).not.toContain('toc');
    expect(written.leftAsWritten).toEqual([]);
  });

  it('nests no entry with Use flat table of contents on', async () => {
    const flat = contents((toc) => void (toc.flat = true));
    expect(await compile({ items: BOOK, format: headed, compile: flat })).toContain(
      '* [Contents][]\n* [Part One][]\n* [Chapter][]\n* [Section][]\n',
    );
  });

  it('sets the entries at the top in bold with Bold top-level items on, in a flat list too', async () => {
    const bold = contents((toc) => {
      toc.html.boldTopLevel = true;
      toc.flat = true;
    });
    expect(await compile({ items: BOOK, format: headed, compile: bold })).toContain(
      '* **[Contents][]**\n* **[Part One][]**\n* [Chapter][]\n* [Section][]\n',
    );
  });

  it('leaves out the headings of a layout that hides its entry, and keeps those under it', async () => {
    const output = await compile({ items: BOOK, format: hidesFolders });
    expect(output).toContain('# Part One');
    expect(output).toContain('* [Contents][]\n    * [Chapter][]\n        * [Section][]\n');
    expect(output).not.toContain('* [Part One]');
  });

  it('warns of a title that no heading beside the list shows', async () => {
    const settings = async (title: string) =>
      (await told({ items: BOOK, format: headed, compile: titledAs(title) })).settings;
    expect(await settings('In this book')).toContain('table-of-contents/title');
    const renamed = [{ ...BOOK[0]!, title: 'In this book' }, BOOK[1]!];
    const { settings: shown } = await told({
      items: renamed,
      format: headed,
      compile: titledAs('In this book'),
    });
    expect(shown).not.toContain('table-of-contents/title');
  });

  it('writes each heading as plain text with links off', async () => {
    expect(await compileWith(BOOK, { links: false })).toContain(
      '# Contents\n\n* Contents\n* Part One\n    * Chapter\n        * Section\n',
    );
  });

  it('stops on a list of pages, as it writes one file', async () => {
    await expect(() => compileWith(BOOK, PAGES)).rejects.toThrow(
      'Unsupported: a table of contents that lists pages, in a compile to one file. Compile to many files by a custom field, or have the table of contents list headings',
    );
  });

  it('takes three levels in a project with no Table of Contents settings, as a new one has', async () => {
    const output = await compile({ items: BOOK, format: headed, compile: none });
    expect(output).toContain('        * [Section][]\n');
  });

  it('leaves out a title run into its text, which is no heading', async () => {
    const output = await compile({ items: BOOK, format: runIn });
    expect(output).toContain('* [Contents][]\n    * [Chapter][]\n');
    expect(output).not.toContain('* [Part One]');
  });

  it('leaves out a section with no heading, and fills a <$toc> at the end of the text', async () => {
    const items = [...BOOK.slice(1), { id: 'END', text: '<$toc>' }];
    expect(await compile({ items, format: bareText })).toMatch(/\n\* \[Part One\]\[\]$/);
  });

  it('links a heading that repeats a name by its reference label', async () => {
    const items = [
      BOOK[0]!,
      named('ONE', undefined, 'one'),
      { ...named('TWO', undefined, 'two'), title: 'ONE' },
    ];
    expect(await compile({ items, format: headed, compile: LINKS })).toContain(
      '* [ONE][]\n* [ONE][ref1]\n',
    );
  });

  it('links a typed heading that repeats a name by its reference label', async () => {
    const same = { title: '', text: '# Same\\\none' };
    const items = [BOOK[0]!, { id: 'ONE', ...same }, { id: 'TWO', ...same }];
    const output = await compile({ items, format: headed, compile: LINKS });
    expect(output).toContain('* [Contents][]\n* [Same][]\n* [Same][ref1]\n');
    expect(output).toContain('# Same [ref1]\none');
  });

  it('leaves out a heading with no text, and the level that it would nest', async () => {
    const items = [BOOK[0]!, { id: 'T', title: 'Typed', text: '#\\\n\\\n## Below' }];
    for (const format of [headed, pandoc]) {
      const output = await compile({ items, format });
      expect(output).toContain('# Typed');
      expect(output.match(/^ *\* /gm)).toEqual(['* ', '* ', '    * ']);
    }
  });

  it('lists a heading typed in the text, as Markdown reads it', async () => {
    const items = [BOOK[0]!, { id: 'T', title: 'Typed', text: 'one\\\n\\\n## Typed `code`' }];
    expect(await compile({ items, format: headed })).toContain('* [Typed][]\n    * [Typed code][]');
  });

  it('leaves out a metadata block, which Pandoc reads as no heading', async () => {
    const front = '---\\\nname: search-work\\\ndescription: Search the work.\\\n---\\\n\\\n';
    const items = [BOOK[0]!, { id: 'S', title: 'Search', text: `${front}## Search work` }];
    expect(await compile({ items, format: pandoc })).toContain(
      '* [Contents](#contents)\n* [Search](#search)\n    * [Search work](#search-work)\n\n',
    );
  });

  it('leaves an escaped <$toc> as written, without its backslash', async () => {
    const items = [{ id: 'A', title: 'A', text: '\\\\<$toc>' }];
    const output = await compile({ items, format: headed });
    expect(output).toContain('# A\n\n<$toc>\n');
    expect(output).not.toContain('\\<$toc>');
  });

  it('nests a heading one level in from the one before it, past a level the text skips', async () => {
    const items = [
      BOOK[0]!,
      { id: 'T', title: 'Typed', text: 'one\\\n\\\n### Deep\\\n\\\n## Less' },
    ];
    expect(await compile({ items, format: headed })).toContain(
      '* [Contents][]\n* [Typed][]\n    * [Deep][]\n    * [Less][]\n',
    );
  });

  it('leaves a <$toc> that shares its line with other text as written, and says so', async () => {
    const items = [{ id: 'A', title: 'A', text: 'see <$toc>' }];
    const { text: output, leftAsWritten } = await told({ items, format: headed });
    expect(output).toContain('see <$toc>');
    expect(leftAsWritten).toEqual(['<$toc>']);
  });

  it('stops on a <$toc> that is alone in a footnote', async () => {
    const items = [{ id: 'A', title: 'A', text: `x${footnote('<$toc>')}` }];
    await expect(() => compile({ items, format: headed, compile: keepsNotes })).rejects.toThrow(
      `Unsupported: ${CONTENTS}: <$toc> beside other text on its line`,
    );
  });

  it('stops on a <$toc> in a suffix that runs on after the subdocuments', async () => {
    const items = [{ id: 'A', title: 'A', text: 'x' }];
    await expect(() => compile({ items, format: endsSections })).rejects.toThrow(
      `Unsupported: ${CONTENTS}: <$toc> beside other text on its line in "A" (A)`,
    );
  });

  it('stops on a <$toc> in the metadata', async () => {
    const items = [{ id: 'A', title: 'A', text: 'x' }];
    await expect(() => compile({ items, format: listsInMetadata })).rejects.toThrow(
      `Unsupported: ${CONTENTS}: <$toc> beside other text on its line. Put`,
    );
  });

  it('leaves a <$toc> in the Document suffix as written, and says so', async () => {
    const items = [{ id: 'A', title: 'A', text: 'x' }];
    const { text: output, leftAsWritten } = await told({ items, format: endsWithList });
    expect(output).toContain('x<$toc>');
    expect(leftAsWritten).toEqual(['<$toc>']);
  });
});

/** A README page of the fixture's format: its heading, then its list. */
const readme = (name: string, title: string, list: string) =>
  `::: {file="${name}"}\n\n# ${title}\n\n${list}\n\n:::`;

describe('a table of contents in a compile to many files', () => {
  it('lists the pages in its folder and below, by their first heading, linked by path', async () => {
    const written = await files([
      named('INDEX', 'docs/README.md', '<$toc>'),
      named('A', 'docs/a.md', 'one'),
      named('B', 'docs/guide/b.md', 'two'),
      named('OUT', 'other.md', 'three'),
    ]);
    const index = written.get('docs/README.md');
    expect(index).toContain('# INDEX\n\n* [A](a.md)\n* [B](guide/b.md)\n\n');
    expect(index).not.toContain('other.md');
  });

  it('lists a folder below that has its own table of contents as that page alone', async () => {
    const written = await files([
      named('INDEX', 'README.md', '<$toc>'),
      named('DOCS', 'docs/README.md', '<$toc>'),
      named('A', 'docs/a.md', 'one'),
    ]);
    expect(written.get('README.md')).toContain('# INDEX\n\n* [DOCS](docs/README.md)\n\n');
    expect(written.get('README.md')).not.toContain('a.md');
    expect(written.get('docs/README.md')).toContain('# DOCS\n\n* [A](a.md)\n\n');
  });

  it('lists the headings of its own page by default, as in a compile to one file', async () => {
    const written = await files(
      [named('INDEX', 'README.md', '<$toc>'), named('A', 'a.md', 'one')],
      headed,
      {},
    );
    expect(written.get('README.md')).toContain('# INDEX\n\n* [INDEX][]\n\n');
  });

  it('writes each page as plain text with links off', async () => {
    const items = [named('INDEX', 'README.md', '<$toc>'), named('A', 'a.md', 'one')];
    const written = await files(items, headed, { ...PAGES, links: false });
    expect(written.get('README.md')).toContain('# INDEX\n\n* A\n\n');
  });

  it("writes the user guide's shape: each README lists its folder, down to the next README", async () => {
    const written = await files([
      named('ROOT', 'README.md', '<$toc>'),
      named('GUIDE', 'docs/README.md', '<$toc>'),
      named('INSTALL', 'docs/install.md', 'one'),
      named('RECIPES', 'docs/recipes/README.md', '<$toc>'),
      named('SOUP', 'docs/recipes/soup.md', 'two'),
      named('PACKAGE', 'packages/a/README.md', 'three'),
    ]);
    expect(written.get('README.md')).toBe(
      readme('README.md', 'ROOT', '* [GUIDE](docs/README.md)\n* [PACKAGE](packages/a/README.md)'),
    );
    expect(written.get('docs/README.md')).toBe(
      readme('docs/README.md', 'GUIDE', '* [INSTALL](install.md)\n* [RECIPES](recipes/README.md)'),
    );
    expect(written.get('docs/recipes/README.md')).toBe(
      readme('docs/recipes/README.md', 'RECIPES', '* [SOUP](soup.md)'),
    );
  });

  it('names a page whose headings are all below level one by its title', async () => {
    const page = { id: 'U', title: 'Page Title', custom: { targetfile: 'u.md' } };
    const folder = { id: 'F', type: 'Folder' as const, title: 'Folder', children: [page] };
    const bare = { id: 'N', title: 'Bare Page', custom: { targetfile: 'n.md' } };
    const written = await files(
      [named('INDEX', 'README.md', '<$toc>'), folder, bare],
      untitledText,
    );
    expect(written.get('README.md')).toContain('* [Page Title](u.md)\n* [Bare Page](n.md)\n');
  });
});

it('leaves out a page whose layout hides its entry', async () => {
  const page = { id: 'P', title: 'Shown', custom: { targetfile: 'p.md' } };
  const folder = { ...page, id: 'F', type: 'Folder' as const, title: 'Hidden' };
  const items = [
    named('INDEX', 'README.md', '<$toc>'),
    { ...folder, custom: { targetfile: 'f.md' } },
    page,
  ];
  expect((await files(items, hidesFolders)).get('README.md')).toContain(
    '# INDEX\n\n* [Shown](p.md)\n\n',
  );
});

describe('how a list of pages nests', () => {
  /** A README, a page with a page under it, and a page in a folder under that one's level. */
  const nested: ItemSpec[] = [
    named('INDEX', 'README.md', '<$toc>'),
    {
      ...named('A', 'a.md', 'one\\\n\\\n## Two'),
      children: [
        named('B', 'b.md', 'two'),
        { id: 'F', type: 'Folder', title: 'F', children: [named('C', 'c.md', 'three')] },
      ],
    },
  ];
  const listOf = async (
    choices: Partial<ContentsChoices>,
    settings?: (compile: CompileXml) => void,
  ) => (await files(nested, headed, { ...PAGES, ...choices }, settings)).get('README.md');

  it('nests each page as its first item nests in the binder, by default, past Contents Depth', async () => {
    const list = '* [A](a.md)\n    * [B](b.md)\n        * [C](c.md)\n';
    expect(await listOf({})).toContain(list);
    expect(
      await listOf(
        {},
        contents((toc) => void (toc.pandocDepth = 2)),
      ),
    ).toContain(list);
  });

  it('leaves out the pages more levels down than the depth limit', async () => {
    const limited = await listOf({ nesting: { by: 'Binder', depth: 2 } });
    expect(limited).toContain('# INDEX\n\n* [A](a.md)\n    * [B](b.md)\n\n');
  });

  it("nests each page by its top heading's level, down to Contents Depth", async () => {
    const byHeadings = { nesting: { by: 'Headings' } } as const;
    expect(await listOf(byHeadings)).toContain(
      '* [A](a.md)\n    * [B](b.md)\n        * [C](c.md)\n',
    );
    const shallow = contents((toc) => void (toc.pandocDepth = 2));
    expect(await listOf(byHeadings, shallow)).toContain(
      '# INDEX\n\n* [A](a.md)\n    * [B](b.md)\n\n',
    );
  });

  it('nests a page with no heading at level one', async () => {
    const bare = [named('INDEX', 'README.md', '<$toc>'), named('A', 'a.md', 'one')];
    const written = await files(bare, bareText, { ...PAGES, nesting: { by: 'Headings' } });
    expect(written.get('README.md')).toContain('* [A](a.md)');
  });
});

/** The binder item of `model` with ID `id`. */
const itemOf = (model: ScrivenerModel, id: string) =>
  flatten(model.project.binder).find((item) => item.id === id)!;

/** The model of a project of `items`. */
const modelOf = async (items: ItemSpec[]) =>
  readModel(await fixtureProject({ items, format: headed }));

describe('a table of contents in item read', () => {
  const index = named('INDEX', 'README.md', '<$toc>');
  const page = named('A', 'a.md', 'one');

  it('lists the headings of the item alone', async () => {
    const model = await modelOf([
      { id: 'T', title: 'T', text: '<$toc>\\\n\\\n## One\\\n\\\n## Two' },
    ]);
    expect(await readText(model, itemOf(model, 'T'))).toBe(
      '* [One][]\n* [Two][]\n\n## One\n\n## Two',
    );
  });

  it('leaves a <$toc> that shares its line with other text as written, and names the item', async () => {
    const model = await modelOf([{ id: 'T', title: 'T', text: 'see <$toc>' }]);
    const left: unknown[] = [];
    const onLeftAsWritten = (...given: unknown[]) => void left.push(given);
    expect(await readText(model, itemOf(model, 'T'), { onLeftAsWritten })).toBe('see <$toc>');
    expect(left).toEqual([['<$toc>', 'T']]);
  });

  it('lists the pages of the file that holds it, in the compile to the TargetFile field', async () => {
    const model = await modelOf([index, page]);
    const item = itemOf(model, 'INDEX');
    const pagesOf = async () => await itemPages(model, 'targetfile', item, { contents: PAGES });
    expect(await readText(model, item, { contents: PAGES }, pagesOf)).toBe('* [A](a.md)');
  });

  it('stops on a list of pages with no files to list, and says how to correct it', async () => {
    const model = await modelOf([index, page]);
    await expect(() =>
      readText(model, itemOf(model, 'INDEX'), { contents: PAGES }),
    ).rejects.toThrow(
      'Unsupported: a table of contents that lists pages, in a compile to one file in "INDEX" (INDEX). Compile to many files',
    );
  });

  it('stops on a list of pages in an item that no file holds', async () => {
    const model = await modelOf([index, page, named('LOOSE', undefined, '<$toc>')]);
    const loose = itemOf(model, 'LOOSE');
    const pagesOf = async () => await itemPages(model, 'targetfile', loose, { contents: PAGES });
    await expect(() => readText(model, loose, { contents: PAGES }, pagesOf)).rejects.toThrow(
      'Unsupported: a table of contents of pages outside every file in "LOOSE" (LOOSE). Give the item a value in the custom field targetfile',
    );
  });
});

describe('the TargetFile field', () => {
  it("names the files of the project's compile, and none when the project has no such field", async () => {
    expect(targetFileField(await fixtureProject({ items: [named('A', 'a.md', 'one')] }))).toBe(
      'targetfile',
    );
    expect(targetFileField(await fixtureProject({ items: [] }))).toBeUndefined();
  });

  it('stops on a TargetFile field that is not a Text field, whose values name no path', async () => {
    const project = await fixtureProject({
      items: [named('A', 'a.md', 'one')],
      scrivx: (scrivx) => {
        scrivx.customFields = scrivx.customFields.map((field) =>
          field.id === 'targetfile' ? { ...field, type: 'Checkbox' } : field,
        );
      },
    });
    expect(() => targetFileField(project)).toThrow(
      'Unsupported: a TargetFile custom field, "TargetFile", that is a Checkbox field, not a Text field. Delete it, and add a Text field titled TargetFile in the Custom Metadata of Project Settings',
    );
  });
});
