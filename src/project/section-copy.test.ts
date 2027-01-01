import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vite-plus/test';
import { field, fixtureFiles, fixtureOnDisk, separators, STYLES } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { link, rtfDocument } from '../../test/rtf-builder.ts';
import { inStyle } from '../../test/setting-trial.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import { compileModel } from '../compile/compile.ts';
import { findFormatFile } from '../compile/compile-format.ts';
import type { Scrformat } from '../compile/scrformat.ts';
import type { SectionLayoutModel } from '../compile/scrformat-layouts.ts';
import { readDocumentText } from '../document/document.ts';
import type { Scrivx } from './scrivx.ts';
import { readModel } from './model.ts';
import { draftFolder, findItem, flatten, indexBinder, openInMemory } from './project.ts';
import type { Project } from './project.ts';
import type { ProjectStyle } from './project-styles.ts';
import { saveProject } from './save.ts';
import { readSnapshots, takeSnapshot } from './snapshots.ts';
import { copySection, newProjectFromSection, newProjectLike } from './section-copy.ts';
import type { CopiedSection } from './section-copy.ts';
import { emptyMetadata } from '../binder/binder-item.ts';
import { DISK_FOLDER } from '../../test/memory-node-fs.ts';
import { targetFileField } from '../compile/target-file.ts';
import { openProject } from './open-project.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { diskCalls } from './local-files.ts';

// The disk is in memory: each call in its folder, DISK_FOLDER, is answered there.
vi.mock(import('node:fs'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodeFs(await real()),
);
vi.mock(import('node:fs/promises'), async (real) =>
  (await import('../../test/memory-node-fs.ts')).nodePromises(await real()),
);

/** A paragraph of RTF with its formatting, ending in its mark unless it is last. */
const para = (format: string, text: string, last = false) =>
  `\\pard${format}\\pardirnatural ${text}${last ? '' : '\\\n'}`;
/** Text in the style an item's `.styles` file lists at `index`. */
const styled = (index: number, text: string) => `<$Scr_Ps::${index}>${text}<!$Scr_Ps::${index}>`;

/**
 * The Intro page: unstyled text spaced after each paragraph, a Heading 3 kept with the next, and a
 * Note. Details: a Heading 4 kept with the next, and a link to the Intro.
 */
const INTRO = [
  para('\\sa240', 'Spaced words.'),
  para('\\keepn\\sa120', styled(0, 'Setup')),
  para('\\sa240', 'More words.'),
  para('', styled(1, 'Mind the gap.'), true),
].join('');
const DETAILS = [
  para('\\keepn', styled(0, 'Options')),
  para('\\sa240', `See ${link('scrivlnk://INTRO', 'the intro')}.`, true),
].join('');

/** A style of the stylesheet, its formatting one paragraph of RTF. */
const style = (
  name: string,
  id: string,
  format = '',
  extra: Partial<ProjectStyle> = {},
): ProjectStyle => ({
  name,
  id,
  type: 'Para',
  format: readDocumentText(rtfDocument(`\\pard${format}\\pardirnatural Attributes`)),
  ...extra,
});

/** A layout writing the item's text, and its title when `titled`. */
const layout = (name: string, id: string, titled: boolean): SectionLayoutModel => ({
  name,
  id,
  include: titled ? { titles: true, text: true } : { text: true },
  separators: { useDefault: true, ...separators('Single') },
});

/** The section types and custom field a package page uses, in a project's file. */
function pageTypes(scrivx: Scrivx) {
  scrivx.sectionTypes.definitions.push(
    { id: 'T-TITLED', name: 'Package Page with Title' },
    { id: 'T-PAGE', name: 'Package Page' },
  );
  scrivx.customFields.push({ id: 'owner', type: 'Text', title: 'Owner' });
  scrivx.labelSettings.labels.push({ id: '7', name: 'Draft Two' });
  scrivx.keywords = [{ id: 'K1', title: 'Setup', color: [1, 0, 0], children: [] }];
  scrivx.customFields
    .find(({ id }) => id === 'place')!
    .listOptions!.options.push({
      id: '2',
      name: 'Shader',
    });
  const intro = flatten(scrivx.binder).find(({ id }) => id === 'INTRO')!;
  intro.metadata!.labelId = '7';
  intro.metadata!.custom.place = '2';
  intro.keywords = ['K1'];
}

/** The layouts a package page takes, given its section types. */
function pageLayouts(settings: CompileXml) {
  settings.formats[0]!.sectionLayouts.push(
    { typeId: 'T-TITLED', layoutId: 'L-TITLED' },
    { typeId: 'T-PAGE', layoutId: 'L-PAGE' },
  );
}

/** The fixture's format, spacing into empty lines, with the package pages' layouts and styles. */
function pageFormat(format: Scrformat) {
  format.transformations!.plainTextConversion = { state: 'On', conversion: 'Para' };
  format.sectionLayouts.push(
    layout('Package Page with Title', 'L-TITLED', true),
    layout('Package Page', 'L-PAGE', false),
  );
  format.styles!.push(
    { name: 'Heading 3', id: 'F-H3', type: 'Para', prefix: '### ' },
    { name: 'Heading 4', id: 'F-H4', type: 'Para', prefix: '#### ' },
    { name: 'Note', id: 'F-NOTE', type: 'Para', prefix: '> **Note:** ' },
  );
}

/** A project with styles added to its stylesheet, saved and opened again. */
async function withStyles(project: Project, styles: ProjectStyle[]): Promise<Project> {
  project.styles.push(...styles);
  await saveProject(project);
  return { ...(await openInMemory(project.dir, project.files)), fileSystem: project.fileSystem };
}

/** A fixture project on the disk in memory, opened, with styles added to its stylesheet and saved. */
async function fixture(options: FixtureOptions, styles: ProjectStyle[] = []): Promise<Project> {
  return await withStyles(await openProject(fixtureOnDisk(options)), styles);
}

/** A fixture project in memory, opened, with styles added to its stylesheet and saved. */
async function memoryFixture(
  options: FixtureOptions,
  styles: ProjectStyle[] = [],
): Promise<Project> {
  const { dir, files } = fixtureFiles(options);
  return await withStyles(await openInMemory(dir, files), styles);
}

/** The source: the Draft holds a Package folder with the Intro and Details pages. */
function source(
  change: { scrivx?: (scrivx: Scrivx) => void; format?: (format: Scrformat) => void } = {},
  open: typeof fixture = fixture,
) {
  return open(
    {
      items: [
        {
          id: 'PKG',
          title: 'Package',
          type: 'Folder',
          children: [
            {
              id: 'INTRO',
              title: 'Intro',
              section: 'T-TITLED',
              custom: { targetfile: 'README.md', owner: 'Ada' },
              styles: ['S-H3', 'S-NOTE', STYLES.blockQuote],
              text: INTRO,
            },
            {
              id: 'DETAILS',
              title: 'Details',
              section: 'T-PAGE',
              styles: ['S-H4', 'S-GONE'],
              text: DETAILS,
            },
            {
              id: 'USAGE',
              title: 'Usage',
              section: 'T-PAGE',
              text: 'Usage words.',
              notes: `See ${link('scrivlnk://ELSE', 'elsewhere')}.`,
            },
          ],
        },
      ],
      topLevel: [{ id: 'ELSE', title: 'Elsewhere' }],
      scrivx: (scrivx) => {
        pageTypes(scrivx);
        change.scrivx?.(scrivx);
      },
      compile: pageLayouts,
      format: (format) => {
        pageFormat(format);
        change.format?.(format);
      },
    },
    [
      style('Heading 3', 'S-H3', '\\sb240\\keepn'),
      style('Heading 4', 'S-H4', '\\keepn', { next: 'S-H4', shortcut: '2' }),
      style('Note', 'S-NOTE', '\\sa240', { shortcut: '1' }),
    ],
  );
}

/** The target: its Heading 3 has no paragraph formatting of its own, and it lacks the rest. */
async function target(options: Partial<FixtureOptions> = {}) {
  return await fixture(
    {
      items: [{ id: 'HOME', title: 'Home', type: 'Folder', children: [] }],
      format: (format) => {
        format.transformations!.plainTextConversion = { state: 'On', conversion: 'Para' };
        format.styles!.push({ name: 'Heading 3', id: 'F-H3', type: 'Para', prefix: '### ' });
      },
      ...options,
    },
    [style('Heading 3', 'S-H3', '', { shortcut: '2' })],
  );
}

/** A compile of the project, from after its metadata block. */
async function compiled(project: Project): Promise<string> {
  const output = await compileModel(
    await readModel(await openInMemory(project.dir, project.files)),
    {
      author: 'Ada',
    },
  );
  const metadata = output.indexOf('---\n\n');
  return metadata < 0 ? output : output.slice(metadata + '---\n\n'.length);
}

/** The compiled text of the source's two pages, as the source writes them. */
const PAGES = async (project: Project) =>
  (await compiled(project)).slice((await compiled(project)).indexOf('# Intro'));

/** Saves what a copy gives back. */
const save = async (project: Project, copied: CopiedSection) =>
  await saveProject(project, { documents: copied.documents, formats: copied.formats });

/** An item of the project, by title. */
const titled = (project: Project, title: string) =>
  flatten(project.binder).find((item) => item.title === title)!;

/** The titled page's layout with a text sample naming these format styles. */
const sample = (styleIds: string[]) => (format: Scrformat) => {
  const titledLayout = format.sectionLayouts.find(({ id }) => id === 'L-TITLED')!;
  titledLayout.formatting = { text: { styleIds, document: readDocumentText('') } };
};

/** The titled page's layout with a prefix and a suffix in a format style. */
function styledSides(format: Scrformat) {
  const titledLayout = format.sectionLayouts.find(({ id }) => id === 'L-TITLED')!;
  const document = { ...field(inStyle('red')), styleIds: ['F-MARKED'] };
  Object.assign(titledLayout, { prefix: { document }, suffix: { document } });
}

/** The names of what a copy added. */
const names = (added: { name: string }[]) => added.map(({ name }) => name);

/** A new folder on the disk in memory, for a new project. */
const newFolder = () => fs.mkdtempSync(path.join(DISK_FOLDER, 'scriv-section-'));

/** A project whose format has this folder as its front matter, and whose last used format is gone. */
const matterIn = (folder: string) => ({
  compile: (settings: CompileXml) => {
    settings.lastUsedFormats = {};
    settings.formats[0]!.frontAndBackMatter = { defaultFront: { add: true, folderId: folder } };
  },
});

/** Takes the metadata off the item `DETAILS`. */
function bare(scrivx: Scrivx) {
  delete flatten(scrivx.binder).find(({ id }) => id === 'DETAILS')!.metadata;
}

describe('copySection', () => {
  it('copies into a new project and back in place, the compile byte for byte the same', async () => {
    const { dir } = await source();
    await takeSnapshot(dir, 'INTRO', 'Styled', new Date(Date.UTC(2026, 10, 16)), diskCalls);
    await takeSnapshot(dir, 'USAGE', 'Plain', new Date(Date.UTC(2026, 10, 16)), diskCalls);
    const from = await openProject(dir);
    await saveProject(from);
    const before = await compileModel(await readModel(await openProject(from.dir)), {
      author: 'Ada',
    });
    const content = fs.readFileSync(path.join(from.dir, 'Files/Data/INTRO/content.rtf'));
    const made = await newProjectFromSection(
      from,
      'PKG',
      newFolder(),
      'Package',
      'Adas-Mac',
      diskCalls,
    );
    expect(made.copied.renamed).toEqual([]);
    expect(made.copied.settingsDiffering).toEqual([]);
    expect(await compiled(made.project)).toBe(await compiled(from));
    const back = await openProject(from.dir);
    const copy = await copySection(made.project, 'PKG', back, { replace: titled(back, 'Package') });
    expect(made.copied.linksOut).toBe(1);
    expect(copy).toMatchObject({ id: 'PKG', renamed: [], stylesAdded: [], sectionTypesAdded: [] });
    await save(back, copy);
    expect(
      await compileModel(await readModel(await openProject(from.dir)), { author: 'Ada' }),
    ).toBe(before);
    expect(fs.readFileSync(path.join(from.dir, 'Files/Data/INTRO/content.rtf'))).toEqual(content);
    expect((await readSnapshots(from.dir, 'INTRO')).map(({ title }) => title)).toEqual(['Styled']);
  });

  it('keeps paragraph spacing and Keep with Next, and adds the styles the target lacks or has otherwise', async () => {
    const from = await source();
    const into = await target();
    const copied = await copySection(from, 'PKG', into, { parent: titled(into, 'Home') });
    expect(copied.stylesAdded).toEqual([
      { name: 'Heading 3 (2)', from: 'Heading 3' },
      { name: 'Note', from: 'Note' },
      { name: 'Heading 4', from: 'Heading 4' },
    ]);
    expect(names(copied.sectionTypesAdded)).toEqual(['Package Page with Title', 'Package Page']);
    expect(copied.listsAdded).toEqual({
      labels: ['Draft Two'],
      statuses: [],
      keywords: ['Setup'],
      choices: [{ field: 'Place', choice: 'Shader' }],
    });
    await save(into, copied);
    expect(await compiled(into)).toContain(await PAGES(from));
    const shortcuts = Object.fromEntries(into.styles.map(({ name, shortcut }) => [name, shortcut]));
    expect(shortcuts).toMatchObject({ Note: '1', 'Heading 4': undefined });
    const four = into.styles.find(({ name }) => name === 'Heading 4')!;
    expect(four.next).toBe(four.id);
    const added = into.styles.find(({ name }) => name === 'Heading 3 (2)')!;
    const held = fs.readFileSync(path.join(into.dir, 'Files/Data/INTRO/content.styles'), 'utf8');
    expect(held.split(',')[0]).toBe(added.id);
    const rtf = fs.readFileSync(path.join(into.dir, 'Files/Data/INTRO/content.rtf'), 'utf8');
    expect(rtf).toContain('\\keepn\\sa120');
    // Copied again, the styles and section types added before are the copy's own.
    const again = await copySection(from, 'PKG', await openProject(into.dir), {
      parent: undefined,
    });
    expect(again).toMatchObject({ stylesAdded: [], sectionTypesAdded: [], layoutsAdded: [] });
  });

  it('uses the style the target has with the same name and look', async () => {
    const into = await target();
    into.styles.push(style('Note', 'S-OTHER', '\\sa240'));
    into.styles.push(style('Heading 4', 'S-H4', '\\keepn', { next: 'S-H4' }));
    const copied = await copySection(await source(), 'PKG', into, { parent: titled(into, 'Home') });
    expect(names(copied.stylesAdded)).not.toContain('Note');
  });

  it('numbers a style past the names the target has', async () => {
    const into = await target();
    into.styles.push(style('Note', 'S-N1', '\\sa480'), style('Note (2)', 'S-N2', '\\sa720'));
    const copied = await copySection(await source(), 'PKG', into, { parent: titled(into, 'Home') });
    expect(copied.stylesAdded).toContainEqual({ name: 'Note (3)', from: 'Note' });
  });

  it("gives a copy a new ID only where the target uses one, and the copies' links follow", async () => {
    const into = await target({ items: [{ id: 'INTRO', title: 'Taken' }] });
    const copied = await copySection(await source(), 'PKG', into, { parent: draftFolder(into) });
    const [was, now] = copied.renamed[0]!;
    expect(copied.renamed).toHaveLength(1);
    expect(was).toBe('INTRO');
    await save(into, copied);
    const rtf = fs.readFileSync(path.join(into.dir, 'Files/Data/DETAILS/content.rtf'), 'utf8');
    expect(rtf).toContain(`scrivlnk://${now}`);
    expect(indexBinder(into.binder).byId.get('PKG')).toBeDefined();
  });

  it('goes by the levels of the binder, whether or not the folder is front matter', async () => {
    const levels = ['T-SECTION', 'T-SECTION', 'T-HEADING'];
    const from = await fixture({
      items: [
        {
          id: 'F',
          title: 'Front',
          type: 'Folder',
          children: [{ id: 'L', title: 'Loose', text: 'one' }],
        },
      ],
      ...matterIn('F'),
    });
    const into = await target(matterIn('HOME'));
    from.sectionTypes.levels.files = levels;
    into.sectionTypes.levels.files = levels;
    await copySection(from, 'L', into, { parent: titled(into, 'Home') });
    expect(titled(into, 'Loose').metadata?.sectionType?.id ?? '').toBe('');
    into.compileSettings!.formats[0]!.frontAndBackMatter!.defaultFront!.add = false;
    await copySection(from, 'L', into, { replace: titled(into, 'Loose') });
    expect(titled(into, 'Loose').metadata?.sectionType?.id ?? '').toBe('');
  });

  it('gives a copy its type by hand where it sits a level lower in the binder', async () => {
    const from = await fixture({ items: [{ id: 'L', title: 'Loose', text: 'one' }] });
    const into = await target();
    from.sectionTypes.levels.files = ['T-SECTION', 'T-SECTION', 'T-HEADING'];
    into.sectionTypes.levels.files = ['T-SECTION', 'T-SECTION', 'T-HEADING'];
    await copySection(from, 'L', into, { parent: titled(into, 'Home') });
    expect(titled(into, 'Loose').metadata?.sectionType?.id).toBe('T-SECTION');
  });

  it('fixes the level a layout titles a section at, where the copy sits at another', async () => {
    const from = await source();
    const into = await target();
    const copied = await copySection(from, 'PKG', into, { parent: titled(into, 'Home') });
    await save(into, copied);
    expect(await compiled(from)).toContain('## Intro');
    expect(await compiled(into)).toContain('## Intro');
    const { model } = await findFormatFile(await openProject(into.dir));
    const pinned = model.sectionLayouts.find(({ name }) => name === 'Package Page with Title')!;
    expect(pinned.titles?.mmdHashCount).toBe(2);
  });

  it('adds the custom fields the target lacks, with their values', async () => {
    const into = await target({
      scrivx: (scrivx) =>
        void scrivx.customFields.push({ id: 'owner', type: 'Text', title: 'Keeper' }),
    });
    const copied = await copySection(await source(), 'PKG', into, { parent: titled(into, 'Home') });
    expect(copied.fieldsAdded).toEqual(['TargetFile', 'Owner']);
    const owner = into.customFields.find(({ title }) => title === 'Owner')!;
    expect(owner.id).not.toBe('owner');
    expect(findItem(indexBinder(into.binder), 'INTRO').metadata?.custom).toMatchObject({
      [owner.id]: 'Ada',
      targetfile: 'README.md',
    });
  });

  it('refuses a field the target has of another type, and writes nothing', async () => {
    const into = await target({
      scrivx: (scrivx) =>
        void scrivx.customFields.push({ id: 'o', type: 'Checkbox', title: 'Owner' }),
    });
    const from = await source();
    await expect(() =>
      copySection(from, 'PKG', into, { parent: draftFolder(into) }),
    ).rejects.toThrow(
      '"Intro" uses the custom field "Owner", a Text field, and the target has a Checkbox field of that title, so scriv-tools copied nothing.',
    );
    expect(fs.existsSync(path.join(into.dir, 'Files/Data/INTRO'))).toBe(false);
  });

  it('refuses a style the target has no compile format to write for, and writes nothing', async () => {
    const into = await target({ neverCompiled: true });
    const from = await source();
    await expect(() =>
      copySection(from, 'PKG', into, { parent: draftFolder(into) }),
    ).rejects.toThrow(
      '"Intro" uses the style "Heading 3", and the target has no compile format to carry it to, so scriv-tools copied nothing.',
    );
    const untitled = await source({
      scrivx: (scrivx) => {
        delete flatten(scrivx.binder).find(({ id }) => id === 'INTRO')!.title;
      },
    });
    await expect(() =>
      copySection(untitled, 'PKG', into, { parent: draftFolder(into) }),
    ).rejects.toThrow('"Spaced words." uses the style "Heading 3"');
    expect(fs.existsSync(path.join(into.dir, 'Files/Data/INTRO'))).toBe(false);
  });

  it('gives the error of a snapshot index that it cannot read, and writes nothing', async () => {
    const from = await source();
    const folder = path.join(from.dir, 'Snapshots', 'INTRO.snapshots');
    await from.files.writeAll([[path.join(folder, 'index.xml'), Buffer.from('<Snapshots')]]);
    const into = await target();
    await expect(
      copySection(from, 'PKG', into, { parent: draftFolder(into) }),
    ).rejects.not.toBeInstanceOf(EditError);
    expect(fs.existsSync(path.join(into.dir, 'Files/Data/INTRO'))).toBe(false);
  });

  it('takes a custom field whose title differs only in case as the same field', async () => {
    const into = await target({
      scrivx: (scrivx) =>
        void scrivx.customFields.push({ id: 'keeper', type: 'Text', title: 'owner' }),
    });
    const copied = await copySection(await source(), 'PKG', into, { parent: draftFolder(into) });
    expect(copied.fieldsAdded).toEqual(['TargetFile']);
    expect(findItem(indexBinder(into.binder), 'INTRO').metadata?.custom.keeper).toBe('Ada');
  });

  it('refuses one project for both, and an own folder to replace', async () => {
    const from = await source();
    const same = await openProject(from.dir);
    await expect(() => copySection(from, 'PKG', same, { parent: undefined })).rejects.toThrow(
      'The source and the target are the same project, so scriv-tools copied nothing.',
    );
    const into = await target();
    await expect(() =>
      copySection(from, 'PKG', into, { replace: draftFolder(into) }),
    ).rejects.toThrow(
      "is one of the binder's own folders, which a copy can't replace, so scriv-tools copied nothing.",
    );
  });

  it('replaces an item in its place, removing the files of its own the copy does not have', async () => {
    const from = await source();
    const into = await target({
      items: [
        { id: 'FIRST', title: 'First' },
        { id: 'PKG', title: 'Old', children: [{ id: 'INTRO', title: 'Old Intro', notes: 'Old.' }] },
        { id: 'LAST', title: 'Last' },
      ],
    });
    const copied = await copySection(from, 'PKG', into, { replace: titled(into, 'Old') });
    await save(into, copied);
    const reread = await openProject(into.dir);
    expect(draftFolder(reread).children.map(({ title }) => title)).toEqual([
      'First',
      'Package',
      'Last',
    ]);
    expect(copied.renamed).toEqual([]);
    expect(fs.existsSync(path.join(into.dir, 'Files/Data/INTRO/notes.rtf'))).toBe(false);
  });

  it('replaces an item beside the Draft, and the Templates folder it was', async () => {
    const into = await target({
      topLevel: [{ id: 'TOP', title: 'Templates', type: 'Folder' }],
      scrivx: (scrivx) => void (scrivx.templateFolderId = 'TOP'),
    });
    await copySection(await source(), 'PKG', into, { replace: titled(into, 'Templates') });
    expect(into.binder.map(({ id }) => id)).toEqual([draftFolder(into).id, 'PKG']);
    expect(into.templateFolderId).toBeUndefined();
  });

  it('gives an item the section type a folder above gave its subdocuments, and keeps one by hand', async () => {
    const from = await source({
      scrivx: (scrivx) => {
        const draft = scrivx.binder[0]!;
        draft.metadata = { ...emptyMetadata(), sectionType: { id: '', childDefault: 'T-PAGE' } };
        const pkg = draft.children[0]!;
        pkg.metadata = { ...emptyMetadata(), sectionType: { id: '', childDefault: 'T-TITLED' } };
      },
    });
    const into = await target();
    const copied = await copySection(from, 'PKG', into, { parent: titled(into, 'Home') });
    const types = indexBinder(into.binder);
    expect(findItem(types, 'PKG').metadata?.sectionType).toEqual({
      id: 'T-PAGE',
      childDefault: 'T-TITLED',
    });
    expect(findItem(types, 'DETAILS').metadata?.sectionType?.id).toBe('T-PAGE');
    expect(findItem(types, 'INTRO').metadata?.sectionType?.id).toBe('T-TITLED');
    expect(names(copied.sectionTypesAdded).toSorted()).toEqual([
      'Package Page',
      'Package Page with Title',
    ]);
  });

  it('gives a copy of an item with no metadata none, where it takes its section type by its place', async () => {
    const from = await source({ scrivx: bare });
    const into = await target();
    await copySection(from, 'PKG', into, { parent: titled(into, 'Home') });
    expect(findItem(indexBinder(into.binder), 'DETAILS')).not.toHaveProperty('metadata');
  });

  it("carries a folder's default for its subdocuments, named as any section type, and its items keep taking it", async () => {
    const from = await source({
      scrivx: (scrivx) => {
        const pkg = scrivx.binder[0]!.children[0]!;
        pkg.metadata = { ...emptyMetadata(), sectionType: { id: '', childDefault: 'T-PAGE' } };
        for (const page of pkg.children.slice(1)) {
          delete page.metadata!.sectionType;
        }
      },
    });
    const into = await target({
      scrivx: (scrivx) =>
        void scrivx.sectionTypes.definitions.push({ id: 'T-MINE', name: 'Package Page' }),
      compile: (settings) =>
        void settings.formats[0]!.sectionLayouts.push({ typeId: 'T-MINE', layoutId: 'L-HEADING' }),
    });
    await copySection(from, 'PKG', into, { parent: draftFolder(into) });
    const types = indexBinder(into.binder);
    const carried = findItem(types, 'PKG').metadata?.sectionType;
    const added = into.sectionTypes.definitions.find(({ id }) => id === carried?.childDefault);
    expect(carried?.id).toBe('');
    expect(added?.name).toBe('Package Page (2)');
    expect(findItem(types, 'DETAILS').metadata?.sectionType).toBeUndefined();
    expect(findItem(types, 'USAGE').metadata?.sectionType).toBeUndefined();
  });

  it("begins the format's choices in a target that has none for it", async () => {
    const into = await target({ compile: (settings) => void (settings.formats = []) });
    await copySection(await source(), 'PKG', into, { parent: titled(into, 'Home') });
    expect(into.compileSettings!.formats[0]!.sectionLayouts.length).toBeGreaterThan(0);
  });

  it("carries a layout's samples to the target's format styles, and refuses one it lacks", async () => {
    const into = await target();
    const copied = await copySection(await source({ format: sample(['F-MARKED']) }), 'PKG', into, {
      parent: titled(into, 'Home'),
    });
    await save(into, copied);
    const { model } = await findFormatFile(await openProject(into.dir));
    const carried = model.sectionLayouts.find(({ name }) => name === 'Package Page with Title')!;
    expect(carried.formatting?.text?.styleIds).toEqual(['F-MARKED']);
    const other = await target();
    const missing = await source({ format: sample(['F-MISSING']) });
    await expect(() =>
      copySection(missing, 'PKG', other, {
        parent: titled(other, 'Home'),
      }),
    ).rejects.toThrow(
      '"Intro" uses the layout "Package Page with Title", and it names a format style the source\'s compile format lacks, so scriv-tools copied nothing.',
    );
    const aside = (format: Scrformat) => {
      format.styles!.push({ name: 'Aside', id: 'F-ASIDE', type: 'Para' });
      sample(['F-ASIDE'])(format);
    };
    const third = await target();
    const asides = await source({ format: aside });
    await expect(() =>
      copySection(asides, 'PKG', third, { parent: titled(third, 'Home') }),
    ).rejects.toThrow(
      '"Intro" uses the layout "Package Page with Title", and it names the format style "Aside", which the target\'s compile format, "Fixture Format", lacks, so scriv-tools copied nothing.',
    );
  });

  it('names the styles of the target in the prefix and the suffix of a layout', async () => {
    const into = await target({
      format: ({ styles }) => void (styles!.find(({ id }) => id === 'F-MARKED')!.id = 'F-MINE'),
    });
    const from = await source({ format: styledSides });
    const copied = await copySection(from, 'PKG', into, { parent: titled(into, 'Home') });
    await save(into, copied);
    const { model } = await findFormatFile(await openProject(into.dir));
    const carried = model.sectionLayouts.find(({ name }) => name === 'Package Page with Title')!;
    expect(carried.prefix!.document.styleIds).toEqual(['F-MINE']);
    expect(carried.suffix!.document.styleIds).toEqual(['F-MINE']);
  });

  it('adds a section type under a numbered name where the target gives its name another layout', async () => {
    const into = await target({
      scrivx: (scrivx) =>
        void scrivx.sectionTypes.definitions.push({ id: 'T-MINE', name: 'Package Page' }),
      compile: (settings) =>
        void settings.formats[0]!.sectionLayouts.push({ typeId: 'T-MINE', layoutId: 'L-HEADING' }),
    });
    const copied = await copySection(await source(), 'PKG', into, { parent: draftFolder(into) });
    expect(copied.sectionTypesAdded).toContainEqual({
      name: 'Package Page (2)',
      from: 'Package Page',
    });
  });

  it('tells of the settings that reach every section, and the meanings, that it cannot carry', async () => {
    const into = await target({
      compile: (settings) => void (settings.projectSettings.options.convertLinksToMmd = true),
      format: (format) => {
        format.transformations!.plainTextConversion = { state: 'On', conversion: 'Para' };
        format.styles!.push({ name: 'Heading 3', id: 'F-H3', type: 'Para', prefix: '### ' });
        format.mmd!.codeSpanId = 'F-H3';
        format.mmd!.usePandocSyntax = false;
      },
    });
    const from = await source({
      scrivx: (scrivx) => {
        scrivx.sectionTypes.definitions.push({ id: 'T-ASIS', name: 'As Is' });
        scrivx.sectionTypes.definitions.push({ id: 'T-BUILT', name: 'Built In' });
        scrivx.sectionTypes.definitions.push({ id: 'T-BARE', name: 'Bare' });
        const [intro, details, usage] = scrivx.binder[0]!.children[0]!.children;
        intro!.metadata!.sectionType = { id: 'T-ASIS' };
        details!.metadata!.sectionType = { id: 'T-BUILT' };
        usage!.metadata!.sectionType = { id: 'T-BARE' };
      },
      format: (format) => void (format.mmd!.codeSpanId = 'F-NOTE'),
    });
    const layouts = from.compileSettings!.formats[0]!.sectionLayouts;
    layouts.push({ typeId: 'T-ASIS', layoutId: 'AS-IS' }, { typeId: 'T-BUILT', layoutId: 'TEXT' });
    const copied = await copySection(from, 'PKG', into, { parent: draftFolder(into) });
    const assigned = into.compileSettings!.formats[0]!.sectionLayouts;
    expect(assigned).toEqual(
      expect.arrayContaining([
        { typeId: 'T-ASIS', layoutId: 'AS-IS' },
        { typeId: 'T-BUILT', layoutId: 'TEXT' },
      ]),
    );
    expect(copied.settingsDiffering).toEqual([
      {
        place: 'compile panel',
        key: 'convertLinks',
        label: 'Write links as MultiMarkdown',
        source: false,
        target: true,
      },
      {
        place: 'compile format',
        key: 'usePandocSyntax',
        label: 'Use Pandoc syntax',
        source: true,
        target: false,
      },
    ]);
    expect(copied.meaningsLost).toEqual([{ style: 'Note', meaning: 'code span' }]);
    expect(names(copied.sectionTypesAdded)).toContain('Bare');
  });
});

describe('newProjectFromSection', () => {
  it('makes a project from a section of one never compiled', async () => {
    const from = await fixture({
      items: [
        {
          id: 'PKG',
          title: 'Package',
          text: 'Words.',
          children: [{ id: 'ODD', title: 'Odd', section: 'NOPE' }],
        },
      ],
      neverCompiled: true,
      scrivx: (scrivx) => {
        delete scrivx.binder[0]!.children[0]!.metadata;
      },
    });
    const made = await newProjectFromSection(
      from,
      'PKG',
      newFolder(),
      'Package',
      'Adas-Mac',
      diskCalls,
    );
    expect(draftFolder(made.project).children.map(({ id }) => id)).toEqual(['PKG']);
    expect(findItem(indexBinder(made.project.binder), 'ODD').metadata?.sectionType).toBeUndefined();
    expect(made.written.length).toBeGreaterThan(0);
  });

  it('names each item whose section type the source does not list, with the type that it takes', async () => {
    const from = await fixture({
      items: [
        {
          id: 'ONE',
          title: 'One',
          section: 'GONE',
          text: 'one',
          children: [
            { id: 'TWO', title: 'Two' },
            { id: 'BARE', section: 'GONE', text: 'No title here' },
          ],
        },
      ],
      scrivx: ({ sectionTypes }) => {
        sectionTypes.definitions = [{ id: 'T-PART', name: 'Part' }];
        sectionTypes.levels = { folders: [], containers: ['T-PART'], files: [] };
      },
    });
    const made = await newProjectFromSection(from, 'ONE', newFolder(), 'One', 'Adas-Mac');
    expect(made.copied.typesUnlisted).toEqual([
      { title: 'One', type: 'Part' },
      { title: 'No title here', type: undefined },
    ]);
  });

  it('names no title of an item that takes no section type', async () => {
    const from = await fixture({
      items: [{ id: 'ONE', title: 'One', children: [{ id: 'TWO', title: 'Two' }] }],
      scrivx: ({ sectionTypes }) => {
        sectionTypes.levels = { folders: [], containers: [], files: [] };
      },
    });
    const made = await newProjectFromSection(from, 'TWO', newFolder(), 'Two', 'Adas-Mac');
    expect(made.copied.titlesRehashed).toEqual([]);
  });

  it("gives the project the source's section types and layouts, each once, whatever level the section was at", async () => {
    const from = await fixture({
      items: [
        {
          id: 'PART',
          title: 'Part',
          section: 'T-TITLED',
          children: [
            {
              id: 'ONE',
              title: 'One',
              section: 'T-TITLED',
              children: [
                { id: 'TWO', title: 'Two', section: 'T-TITLED' },
                { id: 'BARE', section: 'T-TITLED' },
              ],
            },
          ],
        },
      ],
      scrivx: ({ sectionTypes }) => {
        sectionTypes.definitions.push({ id: 'T-TITLED', name: 'Package Page with Title' });
      },
      compile: pageLayouts,
      format: pageFormat,
    });
    const folder = newFolder();
    const made = await newProjectFromSection(from, 'ONE', folder, 'One', 'Adas-Mac', diskCalls);
    expect(made.project.sectionTypes).toEqual(from.sectionTypes);
    expect(made.copied.sectionTypesAdded).toEqual([]);
    expect(made.copied.layoutsAdded).toEqual([]);
    expect(made.copied.titlesRehashed).toEqual(['One', 'Two']);
    expect(made.copied.typesUnlisted).toEqual([]);
    const { model } = await findFormatFile(made.project);
    expect(model.sectionLayouts).toEqual((await findFormatFile(from)).model.sectionLayouts);
    expect(await compiled(from)).toContain('## One');
    expect((await compiled(made.project)).match(/^#+ .*$/gm)).toEqual(['# One', '## Two']);
    const top = await newProjectFromSection(from, 'PART', folder, 'Part', 'Adas-Mac');
    expect(top.copied.titlesRehashed).toEqual([]);
    const again = await newProjectFromSection(made.project, 'TWO', folder, 'Two', 'Adas-Mac');
    expect(again.project.sectionTypes).toEqual(from.sectionTypes);
  });

  it("writes the source's format over the blank one of the same name", async () => {
    const from = await source({ format: (format) => void (format.name = 'GitHub') }, memoryFixture);
    const folder = path.join(MEMORY_FOLDER, 'Projects');
    const made = await newProjectFromSection(from, 'PKG', folder, 'Package', 'Adas-Mac');
    const formats = path.join(made.project.dir, 'Settings/Compile Formats');
    expect((await made.project.files.promises.readdir(formats)).toSorted()).toEqual([
      'Default.scrformat',
      'GitHub.scrformat',
      'MultiMarkdown.scrformat',
    ]);
    expect(await compiled(made.project)).toBe(await compiled(from));
  });

  it('brings the TargetFile field, which names the files of the copy, and no setting of its own', async () => {
    const made = await newProjectFromSection(
      await source(),
      'PKG',
      newFolder(),
      'Package',
      'Adas-Mac',
      diskCalls,
    );
    expect(targetFileField(made.project)).toBe('targetfile');
    const xml = fs.readFileSync(path.join(made.project.dir, 'Settings/compile.xml'), 'utf8');
    expect(xml).not.toContain('ScrivTools');
  });

  it('gives a project whose next save writes nothing back over a file changed since', async () => {
    const made = await newProjectFromSection(
      await source(),
      'PKG',
      newFolder(),
      'Package',
      'Adas-Mac',
      diskCalls,
    );
    const scrivx = path.join(made.project.dir, 'Package.scrivx');
    fs.writeFileSync(scrivx, 'Scrivener saved this.');
    await saveProject(made.project);
    expect(fs.readFileSync(scrivx, 'utf8')).toBe('Scrivener saved this.');
  });

  it('refuses a project already there on the file system, and writes nothing', async () => {
    const folder = newFolder();
    const there = path.join(folder, 'Package.scriv');
    fs.mkdirSync(there);
    await expect(
      newProjectFromSection(await source(), 'PKG', folder, 'Package', 'Adas-Mac', diskCalls),
    ).rejects.toThrow(`${there} is already there.`);
    expect(fs.readdirSync(there)).toEqual([]);
  });

  it('writes nothing for a copy it refuses', async () => {
    const folder = newFolder();
    await expect(
      newProjectFromSection(await source(), 'NONE', folder, 'Package', 'Adas-Mac', diskCalls),
    ).rejects.toThrow('No item in the binder has the ID NONE.');
    expect(fs.readdirSync(folder)).toEqual([]);
  });
});

describe('newProjectLike', () => {
  const folder = path.join(MEMORY_FOLDER, 'Projects');

  it("takes the source's styles, section types, custom fields and format, and an empty Draft", async () => {
    const from = await source({}, memoryFixture);
    const made = await newProjectLike(from, folder, 'Like', 'Adas-Mac');
    const read = await openInMemory(made.dir, made.files);
    expect(made.dir).toBe(path.join(folder, 'Like.scriv'));
    expect(draftFolder(read).children).toEqual([]);
    expect(names(read.styles)).toEqual(names(from.styles));
    expect(read.sectionTypes).toEqual(from.sectionTypes);
    expect(read.customFields).toEqual(from.customFields);
    expect((await findFormatFile(read)).name).toBe((await findFormatFile(from)).name);
    expect(read.identifier).not.toBe(from.identifier);
  });

  it('compiles for the file type that the source last used its format for', async () => {
    const from = await memoryFixture({
      items: [],
      format: (format) => void (format.supportedTypes = ['mmd-latex', 'mmd-pdf']),
      compile: (settings) => {
        settings.currentFileType = 'mmd-pdf';
        settings.lastUsedFormats = { 'mmd-pdf': 'FMT' };
      },
    });
    const { compileSettings } = await newProjectLike(from, folder, 'Like', 'Adas-Mac');
    expect(compileSettings!.currentFileType).toBe('mmd-pdf');
    expect(compileSettings!.lastUsedFormats).toEqual({ 'mmd-pdf': 'FMT' });
  });

  it('keeps the compile format of a new project where the source was never compiled', async () => {
    const from = await memoryFixture({ items: [], neverCompiled: true });
    const made = await newProjectLike(from, folder, 'Like', 'Adas-Mac');
    expect((await findFormatFile(made)).name).toBe('GitHub');
  });
});
