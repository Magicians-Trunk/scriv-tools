import { EXIT } from '@magicians/command-line/exit-codes';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { refused, streams, told } from '../../test/cli-streams.ts';
import { comicPageFormatting } from '../../test/comic-page.ts';
import { readFormatFile } from '../compile/compile-format.ts';
import type { FormattingSample, LayoutFormatting } from '../compile/scrformat-layouts.ts';
import { documentRichText, documentRtf, plainDocument } from '../document/document.ts';
import { documentInFaces } from '../rtf/font-faces.ts';
import { saveProject } from '../project/save.ts';
import type { StructureItem } from '../binder/structure.ts';
import {
  FORMAT,
  stdout,
  dir,
  shown,
  format,
  formatRan,
  compiled,
  formats,
  newProjectEachTest,
} from '../../test/format-commands.ts';
import type { Tool } from '@magicians/command-line/tool';
import { openProject } from '../project/open-project.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

const run = vi.hoisted(() => ({ command: undefined as Tool | undefined }));

// A project made here is named for Ada's Mac, never this one.
vi.mock(import('../project/local-files.ts'), async (original) => ({
  ...(await original()),
  machineDevice: async () => 'Adas-MacBook-Pro',
}));

beforeAll(async () => {
  run.command = (await import('./main.ts')).tool;
});

newProjectEachTest(() => run.command!);

const styles = async () => (await shown()).design.styles;

/** The format's file, its XML elements of a name with their content. */
async function elements(name: string) {
  const xml = fs.readFileSync((await shown()).file, 'utf8');
  return [...xml.matchAll(new RegExp(`<${name}[ >][\\s\\S]*?</${name}>`, 'g'))].map(
    ([held]) => held,
  );
}

/** A format style's formatting, as the format's file now holds it, as RTF. */
async function styleFormatting(name: string) {
  const { model } = await readFormatFile((await shown()).file);
  return documentRtf(model.styles!.find((style) => style.name === name)!.format!);
}

/** A layout's formatting, as the format's file now holds it. */
async function layoutFormatting(name: string) {
  const { model } = await readFormatFile((await shown()).file);
  return model.sectionLayouts.find((layout) => layout.name === name)!.formatting!;
}

/** A sample as it reads: italic in the font's italic face, as the writer writes it, or not. */
function reads({ document }: FormattingSample) {
  const { fonts, ...rich } = documentInFaces(documentRichText(document), []);
  return { ...rich, font: fonts[0] };
}

/** What a layout's formatting reads as: its settings, and each sample's rich text. */
const looks = (formatting: LayoutFormatting) =>
  Object.fromEntries(
    Object.entries(formatting).map(([key, value]) => [
      key,
      typeof value === 'object' ? reads(value) : value,
    ]),
  );

/** The format's layouts, by name. */
const layoutNames = async () => (await shown()).design.layouts.map(({ name }) => name);

/** The compile once the Text Only layout has only a title, changed as given. */
async function titled(...rest: string[]) {
  await format('layout', dir, 'Text Only', '--title', 'yes', '--text', 'no', ...rest);
  return compiled();
}

/** The layout Text Only, as `format layout` prints it. */
const textOnly = async () => JSON.parse(await format('layout', dir, 'Text Only'));

describe('format layout', () => {
  it("changes a layout's title options and what it includes", async () => {
    await format('layout', dir, 'Text Only', '--title', 'yes', '--hashes', '3');
    await format('layout', dir, 'Text Only', '--title-prefix', 'On ', '--title-case', 'Uppercase');
    expect(await compiled()).toBe('# Guide\n\n### On PAGE\n\n# Page\n\nBody\n\n```\ncode\n```\n');
    expect(
      await told(run.command!, ['format', 'layout', dir, 'Text Only', '--hashes', 'many']),
    ).toContain('--hashes takes a whole number from 0, or level.');
  });

  it('shows a layout with the style of each part, and gives a part a style by its name', async () => {
    const was = await textOnly();
    expect(was).toMatchObject({ name: 'Text Only', titles: false, text: true });
    expect(was.styles).toMatchObject({ title: {}, titlePrefix: {}, titleSuffix: {}, notes: {} });
    const parts = ['title', 'prefix', 'suffix', 'text'];
    const given = parts.flatMap((part) => [`--${part}-style`, 'Block Quote']);
    await format('layout', dir, 'Text Only', ...given);
    const quote = { paragraph: 'Block Quote' };
    expect((await textOnly()).styles).toMatchObject({
      title: quote,
      titlePrefix: quote,
      titleSuffix: quote,
      text: quote,
      notes: {},
    });
    await format('layout', dir, 'Text Only', '--prefix-style', '');
    expect((await textOnly()).styles).toMatchObject({ title: quote, titlePrefix: {}, text: quote });
  });

  it('shows the ID of a style that the format does not hold', async () => {
    await format('layout', dir, 'Text Only', '--title-style', 'Block Quote');
    const file = path.join(dir, 'Settings', 'Compile Formats', `${FORMAT}.scrformat`);
    const held = fs.readFileSync(file, 'utf8');
    const [style, id] = /<Style Name="Block Quote" ID="([^"]+)"/.exec(held)!;
    fs.writeFileSync(file, held.replace(style, '<Style Name="Block Quote" ID="OTHER"'));
    expect((await textOnly()).styles.title).toEqual({ paragraph: id });
  });

  it('refuses a style that a part can not take, and changes nothing', async () => {
    const before = await shown();
    for (const [style, why, exit] of [
      ['Nowhere', 'Nowhere', EXIT.notFound],
      ['Code Span', 'styles only characters, and this takes a paragraph style', EXIT.failed],
    ] as const) {
      const rest = ['format', 'layout', dir, 'Text Only', '--title-style', style];
      expect(await told(run.command!, rest, exit)).toContain(why);
      expect(await shown()).toEqual(before);
    }
  });

  it('refuses a case that no format writes, and changes nothing', async () => {
    const error = await told(run.command!, [
      'format',
      'layout',
      dir,
      'Text Only',
      '--title-case',
      'Bold',
    ]);
    expect(error.split('\n')[0]).toBe(
      '--title-case takes Normal, Uppercase, SmallCaps, or Lowercase, not Bold.',
    );
    expect((await shown()).design.layouts[2]?.titleCase).toBe('Normal');
  });

  it('writes a title with a number of hashes, with none, or by the level of its item', async () => {
    expect(await titled('--hashes', '0')).toBe('# Guide\n\nPage');
    expect((await shown()).design.layouts[2]?.hashCount).toBe(0);
    expect(await titled('--hashes', 'level')).toBe('# Guide\n\n## Page');
    expect((await shown()).design.layouts[2]).not.toHaveProperty('hashCount');
  });

  it("puts a title's prefix and suffix outside its hashes", async () => {
    const edges = ['--title-prefix', 'A ', '--title-suffix', ' Z', '--text', 'no'];
    await format('layout', dir, 'Text Only', '--title', 'yes', ...edges);
    await format('set', dir, '--closing-hashes', 'yes');
    expect(await compiled()).toContain('## A Page Z ##');
    await format('layout', dir, 'Text Only', '--prefix-inside-hashes', 'no');
    expect(await compiled()).toContain('A ## Page Z ##');
    await format('layout', dir, 'Text Only', '--suffix-inside-hashes', 'no');
    expect(await compiled()).toContain('A ## Page ## Z');
  });

  it('adds, copies, renames and removes layouts, by name', async () => {
    await format('layout', dir, 'Synopsis', '--add', '--text', 'no', '--synopsis', 'yes');
    await format(
      'layout',
      dir,
      'Synopsis',
      '--copy',
      'Notes',
      '--synopsis',
      'no',
      '--notes',
      'yes',
    );
    await format('layout', dir, 'Notes', '--name', 'Notes Only');
    expect(await layoutNames()).toEqual([
      'Folder Title',
      'Title and Text',
      'Text Only',
      'Synopsis',
      'Notes Only',
    ]);
    const { layouts } = (await shown()).design;
    expect(layouts[3]).toMatchObject({ titles: true, text: false, synopsis: true, notes: false });
    expect(layouts[4]).toMatchObject({ titles: true, text: false, synopsis: false, notes: true });
    const file = fs.readFileSync(
      path.join(dir, 'Settings', 'Compile Formats', `${FORMAT}.scrformat`),
      'utf8',
    );
    const start = file.indexOf(`<Layout Name="Synopsis" ID="${layouts[3]!.id}">`);
    const synopsis = file.slice(start, file.indexOf('</Layout>', start));
    expect(synopsis).toMatch(
      /<\/Formatting>\n {12}<Separators UseDefault="Yes">\n {16}<Before Type="Single"\/>\n {16}<Between Type="Single"\/>\n {16}<AfterOverride Use="No" Type="Single"\/>\n {12}<\/Separators>\n {8}$/,
    );
    await format('layout', dir, 'Synopsis', '--remove', '--yes');
    expect(await layoutNames()).not.toContain('Synopsis');
    expect(await refused(formatRan('layout', dir, 'Text Only', '--add'))).toContain(
      'There is already a layout called "Text Only".',
    );
    expect(
      await refused(formatRan('layout', dir, 'Text Only', '--copy', 'Folder Title')),
    ).toContain('There is already a layout called "Folder Title".');
    expect(await refused(formatRan('layout', dir, 'Text Only', '--remove'))).toContain(
      'is still used',
    );
    expect(await refused(formatRan('layout', dir, 'Gone', '--remove'), EXIT.notFound)).toContain(
      'There is no layout called "Gone".',
    );
  });

  it('refuses a layout the name of another, and leaves one renamed to the name it has as it is', async () => {
    const { file } = await shown();
    const before = fs.readFileSync(file, 'utf8');
    expect(
      await refused(formatRan('layout', dir, 'Text Only', '--name', 'Folder Title')),
    ).toContain('There is already a layout called "Folder Title".');
    await format('layout', dir, 'Text Only', '--name', 'Text Only');
    expect(fs.readFileSync(file, 'utf8')).toBe(before);
    await format('layout', dir, 'Text Only', '--name', 'Body');
    const names = (await shown()).design.layouts.map(({ name }) => name);
    expect(names).toEqual(['Folder Title', 'Title and Text', 'Body']);
  });
});

describe('format assign', () => {
  it('gives a section type a layout, both by name', async () => {
    await format('assign', dir, 'Section', 'Title and Text');
    expect((await shown()).sectionTypes.Section).toBe('Title and Text');
    expect(await compiled()).toBe('# Guide\n\n# Page\n\n# Page\n\nBody\n\n```\ncode\n```\n');
    expect(
      await refused(formatRan('assign', dir, 'Chapter', 'Text Only'), EXIT.notFound),
    ).toContain(
      'There is no section type called "Chapter". There are: Heading, Sub-Heading, Section',
    );
  });
  it('gives a section type As-Is, which compiles its text alone, and shows it', async () => {
    await format('assign', dir, 'Section', 'Title and Text');
    await format('assign', dir, 'Section', 'As-Is');
    expect((await shown()).sectionTypes.Section).toBe('As-Is');
    const section = (await openProject(dir)).sectionTypes.definitions.find(
      ({ name }) => name === 'Section',
    )!;
    expect((await openProject(dir)).compileSettings!.formats.at(-1)!.sectionLayouts).toContainEqual(
      { typeId: section.id, layoutId: 'AS-IS' },
    );
    expect(await compiled()).toBe('# Guide\n\n# Page\n\nBody\n\n```\ncode\n```\n');
  });
  it("gives the format's own layout named As-Is, where it has one", async () => {
    await format('layout', dir, 'Title and Text', '--copy', 'As-Is');
    await format('assign', dir, 'Section', 'As-Is');
    expect((await shown()).sectionTypes.Section).toBe('As-Is');
    expect(await compiled()).toBe('# Guide\n\n# Page\n\n# Page\n\nBody\n\n```\ncode\n```\n');
  });
  it('gives a format with no choices of its own that one layout, and the other types none', async () => {
    const project = await openProject(dir);
    for (const choices of project.compileSettings!.formats) {
      choices.id = 'DEFAULT';
      choices.frontAndBackMatter = { defaultFront: { add: true, folderId: 'FRONT' } };
    }
    await saveProject(project);
    await format('assign', dir, 'Section', 'Title and Text');
    const { sectionTypes, design } = await shown();
    expect(sectionTypes).toEqual({ Section: 'Title and Text' });
    const sectionId = project.sectionTypes.definitions.find(({ name }) => name === 'Section')!.id;
    const layoutId = design.layouts.find(({ name }) => name === 'Title and Text')!.id;
    expect((await openProject(dir)).compileSettings!.formats.at(-1)).toEqual({
      id: expect.any(String),
      sectionLayouts: [{ typeId: sectionId, layoutId }],
    });
    expect(await compiled()).toBe('# Page\n\n# Page\n\nBody\n\n```\ncode\n```\n');
  });
});

describe('format style', () => {
  it('sets what a compile writes around a style, and how it treats its text', async () => {
    await format('style', dir, 'Code Block', '--prefix', '~~~\n', '--suffix', '\n~~~\n');
    await format('style', dir, 'Code Block', '--line-prefix', '> ', '--raw-markup', 'no');
    expect(await compiled()).toContain('~~~\n> code\n~~~\n');
    await format('style', dir, 'Code Block', '--delete-text', 'yes');
    expect(await compiled()).not.toContain('code');
  });

  it('refuses a prefix whose fence differs from the one its suffix closes, and changes nothing', async () => {
    const before = await styles();
    expect(
      await refused(formatRan('style', dir, 'Code Block', '--prefix', '~~~\n'), EXIT.usage),
    ).toContain(
      'The "Code Block" style opens the fence ~~~ before its text, but closes it with ``` after its text. The fences differ, so the code block would not close, and nothing changed. Give the style the matching closing fence, ~~~, after its text.',
    );
    expect(await styles()).toEqual(before);
  });

  it('lists on stderr the language styles that take the tab indent of the Code Block', async () => {
    await stdout('style', 'add', dir, 'Code Block ts');
    await format('style', dir, 'Code Block', '--raw-markup', 'yes');
    const indent = ['--prefix', '', '--suffix', '', '--line-prefix', '\t'];
    const { stderr } = await streams(run.command!, [
      'format',
      'style',
      dir,
      'Code Block',
      ...indent,
    ]);
    expect(stderr).toContain(
      'so this style takes the tab indent too, with no fence or language: "Code Block ts".',
    );
    expect((await styles()).find(({ name }) => name === 'Code Block ts')).toMatchObject({
      prefix: '',
      suffix: '',
      paraPrefix: '\t',
    });
  });

  it('adds a style to the format and the project, and removes one from the format', async () => {
    await format('style', dir, 'Aside', '--add', 'Para', '--prefix', '<aside>');
    expect((await styles()).at(-1)).toMatchObject({
      name: 'Aside',
      type: 'Para',
      prefix: '<aside>',
    });
    expect(fs.readFileSync(path.join(dir, 'Files', 'styles.xml'), 'utf8')).toContain('Aside');
    await format('style', dir, 'Aside', '--remove', '--yes');
    expect((await styles()).map(({ name }) => name)).not.toContain('Aside');
    expect(await refused(formatRan('style', dir, 'Strong', '--add', 'Char'))).toContain(
      'There is already a style called "Strong".',
    );
    expect(await told(run.command!, ['format', 'style', dir, 'Other', '--add', 'Bold'])).toContain(
      '--add takes Para, Char, or Para+Char, not Bold.',
    );
  });
});

describe('format copy, use and delete', () => {
  it('needs the format that it uses, as its schema says', async () => {
    expect(await told(run.command!, ['format', 'use', dir])).toContain(
      'scriv-tools format use needs FORMAT.',
    );
  });

  it('makes a new format with the starting layouts, and compiles with it', async () => {
    const made = path.join(dir, 'Settings', 'Compile Formats', 'Fresh.scrformat');
    expect(await format('new', dir, 'Fresh', '--dry-run')).toContain(made);
    expect(fs.existsSync(made)).toBe(false);
    expect(await format('new', dir, 'Fresh')).toContain(made);
    expect(await formats()).toEqual(['Fresh', FORMAT]);
    const { design, sectionTypes } = await shown();
    expect(design.name).toBe('Fresh');
    expect(design.layouts).toHaveLength(8);
    expect(sectionTypes).toEqual({});
    expect(await refused(formatRan('new', dir, 'Fresh'))).toContain('Fresh');
  });
  it('copies a format, compiles with the one it is told to use, and deletes one', async () => {
    const written = await format('copy', dir, FORMAT, 'Titled');
    const copy = path.join(dir, 'Settings', 'Compile Formats', 'Titled.scrformat');
    expect(written).toContain(copy);
    expect(await formats()).toEqual([FORMAT, 'Titled']);
    expect((await shown()).design.name).toBe('Titled');
    await format('layout', dir, 'Text Only', '--title', 'yes');
    expect(await compiled()).toContain('## Page\n\n# Page');
    await format('use', dir, FORMAT);
    expect((await shown()).design.name).toBe(FORMAT);
    expect(await compiled()).not.toContain('## Page');
    expect(await refused(formatRan('delete', dir, 'Titled'))).toContain(
      'Nothing changed, because there is no terminal for the question.',
    );
    expect(fs.existsSync(copy)).toBe(true);
    expect(await format('delete', dir, 'Titled', '--yes')).toContain(copy);
    expect(fs.existsSync(copy)).toBe(false);
    expect(await formats()).toEqual([FORMAT]);
    expect(await refused(formatRan('delete', dir, FORMAT, '--yes'))).toContain(
      'A project needs a format to compile with.',
    );
  });
  it('gives the copy a style for each language of the code block style --mapping names', async () => {
    const mapping = path.join(dir, '..', 'mapping.json');
    fs.writeFileSync(mapping, JSON.stringify({ code: 'Listing' }));
    await format(
      'style',
      dir,
      'Listing',
      '--add',
      'Para',
      '--prefix',
      '```\n',
      '--suffix',
      '\n```',
    );
    const source = path.join(dir, '..', 'source');
    const [draft]: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
    // The first intake named the folder and the page by their items' IDs.
    const [guide] = draft!.children;
    const page = path.join(source, `Guide [${guide!.id}]`, `Page [${guide!.children[0]!.id}].md`);
    fs.writeFileSync(page, '# Page\n\n```ts\nlet x;\n```\n');
    await stdout('item', 'ingest', dir, `id:${draft!.id}`, source, '--mapping', mapping);
    await format('style', dir, 'Listing ts', '--remove', '--yes');
    await format('copy', dir, FORMAT, 'Unmapped');
    expect((await shown()).design.styles.map(({ name }) => name)).not.toContain('Listing ts');
    await format('copy', dir, FORMAT, 'Mapped', '--mapping', mapping);
    const copied = (await shown()).design.styles;
    expect(copied.find(({ name }) => name === 'Listing ts')).toMatchObject({ prefix: '```ts\n' });
    expect(await compiled()).toBe('# Guide\n\n# Page\n\n```ts\nlet x;\n```');
  });
});

describe('paragraph spacing in a format', () => {
  it("gives text in no style an overriding layout's text spacing, as Scrivener writes it", async () => {
    await format(
      'layout',
      dir,
      'Text Only',
      '--override-formatting',
      'yes',
      '--space-before',
      '480',
    );
    expect(await compiled()).toContain('# Page\n\n\n\nBody\n```');
    const layout = (await shown()).design.layouts.find(({ name }) => name === 'Text Only');
    expect(layout).toMatchObject({
      overrideFormatting: true,
      textSpaceBefore: 480,
      textSpaceAfter: 0,
    });
    const texts = (await elements('Formatting')).filter((held) => held.includes('Override="Yes"'));
    expect(texts).toHaveLength(1);
    expect(texts[0]).toMatch(/<Text><!\[CDATA\[[^\]]*\\pard[^\n]*\\sb480\\pardirnatural/);
    await format('layout', dir, 'Text Only', '--override-formatting', 'no', '--space-before', '0');
    expect(await compiled()).toBe('# Guide\n\n# Page\n\nBody\n\n```\ncode\n```\n');
  });

  it("gives text in a format style that style's own spacing", async () => {
    await format('style', dir, 'Code Block', '--space-before', '480', '--space-after', '240');
    expect(await compiled()).toBe('# Guide\n\n# Page\n\nBody\n\n\n\n```\ncode\n```\n\n');
    expect((await styles()).find(({ name }) => name === 'Code Block')).toMatchObject({
      spaceBefore: 480,
      spaceAfter: 240,
    });
  });

  it('keeps the formatting of a layout it copies', async () => {
    await format(
      'layout',
      dir,
      'Text Only',
      '--override-formatting',
      'yes',
      '--space-after',
      '240',
    );
    await format('layout', dir, 'Text Only', '--copy', 'Spaced');
    const { layouts } = (await shown()).design;
    expect(layouts.find(({ name }) => name === 'Spaced')).toMatchObject({
      overrideFormatting: true,
      textSpaceBefore: 0,
      textSpaceAfter: 240,
    });
  });

  it("adds a layout with Scrivener's plain formatting, saying it is not a copy", async () => {
    const added = await streams(run.command!, ['format', 'layout', dir, 'Plain', '--add']);
    expect(added.stderr).toBe(
      'The new layout has the plain formatting samples, and does not override the text formatting. To start from a copy of a different layout, use: scriv-tools format layout <PROJECT> <layout> --copy <new name>\n',
    );
    expect(added.exit).toBe(EXIT.done);
    expect(looks(await layoutFormatting('Plain'))).toEqual(looks(await comicPageFormatting()));
    await format('assign', dir, 'Section', 'Plain');
    expect(await compiled()).toBe('# Guide\n\n## Page\n\n# Page\n\nBody\n\n```\ncode\n```\n');
    const spaced = ['--space-before', '120', '--space-after', '240'];
    await format('layout', dir, 'Plain', '--override-formatting', 'yes', ...spaced);
    const { layouts } = (await shown()).design;
    expect(layouts.find(({ name }) => name === 'Plain')).toMatchObject({
      overrideFormatting: true,
      textSpaceBefore: 120,
      textSpaceAfter: 240,
    });
  });

  it("gives a language's new style the format's Code Block formatting, spacing and all", async () => {
    await format('style', dir, 'Code Block', '--space-before', '480', '--space-after', '240');
    // The project's own Code Block, which the language's project style copies, holds no paragraph.
    const project = await openProject(dir);
    project.styles.find(({ name }) => name === 'Code Block')!.format = plainDocument('');
    await saveProject(project);
    const source = path.join(dir, '..', 'source');
    const [draft]: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
    // The first intake named the folder and the page by their items' IDs.
    const [guide] = draft!.children;
    const page = path.join(source, `Guide [${guide!.id}]`, `Page [${guide!.children[0]!.id}].md`);
    fs.writeFileSync(page, '# Page\n\n```ts\nlet x;\n```\n');
    await stdout('item', 'ingest', dir, `id:${draft!.id}`, source);
    expect((await styles()).find(({ name }) => name === 'Code Block ts')).toMatchObject({
      prefix: '```ts\n',
      spaceBefore: 480,
      spaceAfter: 240,
    });
    expect(await styleFormatting('Code Block ts')).toBe(await styleFormatting('Code Block'));
    expect(await compiled()).toBe('# Guide\n\n# Page\n\n\n\n```ts\nlet x;\n```\n\n');
  });

  it('gives a format one style for a language, however many lines its code has', async () => {
    const source = path.join(dir, '..', 'source');
    const [draft]: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
    const [guide] = draft!.children;
    const page = path.join(source, `Guide [${guide!.id}]`, `Page [${guide!.children[0]!.id}].md`);
    fs.writeFileSync(page, '# Page\n\n```ts\nlet x;\nlet y;\n```\n');
    await stdout('item', 'ingest', dir, `id:${draft!.id}`, source);
    expect((await styles()).filter(({ name }) => name === 'Code Block ts')).toHaveLength(1);
  });

  it("spaces a style that --add makes, from the project style's formatting", async () => {
    await format('style', dir, 'Aside', '--add', 'Para', '--space-before', '120');
    await format('style', dir, 'Aside', '--space-after', '240');
    expect((await styles()).find(({ name }) => name === 'Aside')).toMatchObject({
      spaceBefore: 120,
      spaceAfter: 240,
    });
  });

  it("compiles a style that --add makes with the project style's spacing, as before", async () => {
    await format('set', dir, '--paragraph-spacing', 'yes');
    await format('style', dir, 'Block Quote', '--remove', '--yes');
    const source = path.join(dir, '..', 'source');
    const [draft]: StructureItem[] = JSON.parse(await stdout('binder', 'show', dir));
    const [guide] = draft!.children;
    const page = path.join(source, `Guide [${guide!.id}]`, `Page [${guide!.children[0]!.id}].md`);
    fs.writeFileSync(page, '# Page\n\n> quote\n\nBody\n');
    await stdout('item', 'ingest', dir, `id:${draft!.id}`, source);
    const editors = await compiled();
    await format('style', dir, 'Block Quote', '--add', 'Para');
    expect(await compiled()).toBe(editors);
  });

  it('refuses spacing where a style has no formatting to give it', async () => {
    expect(await refused(formatRan('style', dir, 'Strong', '--space-after', '240'))).toContain(
      'The style "Strong" has no paragraph formatting of its own to space.',
    );
    expect(
      await told(run.command!, ['format', 'style', dir, 'Code Block', '--space-after', 'wide']),
    ).toContain('--space-after takes a whole number, from 0.');
  });
});
