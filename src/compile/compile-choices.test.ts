import { filtered } from '../../test/compile-project.ts';
import * as path from 'node:path';
import { findFormat } from './compiled-format.ts';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { readCompileChoices, setCompileChoices } from './compile-choices.ts';
import { readFormatChoices, setFormatChoices } from './format-choices.ts';
import type { Author, CompileXml } from './compile-xml.ts';
import { compileScopeSchema } from './compile-settings.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { UnsupportedError } from '../project/unsupported.ts';
import { items, compiled } from '../../test/compile-choices-project.ts';
import { readTextAsync, textBytes } from '../project/files.ts';
import { heldFixture } from '../../test/held-fixture.ts';

/** Compile settings of the sitting, whose format has back matter and no front matter. */
const BACK_ALONE = heldFixture('sitting-results/groups/11-label-gone');

async function opened(options = {}) {
  const { dir, files } = fixtureFiles({ items, ...options });
  return { dir, files, project: await openInMemory(dir, files) };
}

/** The authors after a change of the Authors field. */
async function changedAuthors(held: Author[], author: string) {
  const { project } = await opened();
  project.compileSettings!.projectSettings.metadata!.authors = held;
  await setCompileChoices(project, { author });
  return project.compileSettings!.projectSettings.metadata!.authors;
}

const formatOf = async (project: Awaited<ReturnType<typeof openInMemory>>) =>
  (await readModel(project)).format;

describe('compile choices', () => {
  it('reads what the settings file holds', async () => {
    const { project } = await opened({
      compile: (settings: CompileXml) => {
        settings.projectSettings.options.removeHyperlinks = true;
        settings.projectSettings.options.convertLinksToMmd = true;
      },
    });
    const choices = readCompileChoices(project);
    expect(choices.scope).toBe('Included');
    expect(choices.removeHyperlinks).toBe(true);
    expect(choices.convertLinks).toBe(true);
    expect(choices.filter).toBeUndefined();
  });

  it('saves a change to the file, and a project read again compiles with it', async () => {
    const { dir, files, project } = await opened();
    await setCompileChoices(project, {
      projectTitle: 'A New Name',
      metadata: [{ key: 'Title', value: '<$projecttitle>' }],
      replacements: [{ replace: 'one', with: 'ONE-CHANGED', caseSensitive: true }],
    });
    await saveProject(project);
    const again = await openInMemory(dir, files);
    expect(readCompileChoices(again).projectTitle).toBe('A New Name');
    const text = await compiled(again);
    expect(text).toContain('ONE-CHANGED');
    expect(text).toContain('title: A New Name');
  });

  it('keeps, where they were, settings it does not read, and says it does not read them', async () => {
    const { dir, files } = fixtureFiles({
      items,
      compile: (settings: CompileXml) => {
        settings.projectSettings.metadata!.projectTitle = 'Before';
      },
    });
    const file = path.join(dir, 'Settings', 'compile.xml');
    const held = (await readTextAsync(files.promises, file)).replace(
      '<Filter',
      '<Group Kind="X"/>\n            <Filter',
    );
    await files.writeAll([[file, textBytes(held)]]);
    const project = await openInMemory(dir, files);
    expect(project.unsupported.compileSettings).toEqual({
      unknown: new Set(),
      missing: new Set(),
      kept: new Set(['a Group element in Content']),
    });
    await setCompileChoices(project, { projectTitle: 'Renamed' });
    await saveProject(project);
    expect(await readTextAsync(files.promises, file)).toBe(
      held.replace('<ProjectTitle>Before<', '<ProjectTitle>Renamed<'),
    );
  });

  it('reads the Template attribute of a project made from a template, compiles, and keeps it as written', async () => {
    const { dir, files } = fixtureFiles({
      items,
      compile: (settings: CompileXml) => {
        settings.projectSettings.metadata!.projectTitle = 'Before';
      },
    });
    const file = path.join(dir, 'Settings', 'compile.xml');
    const held = new TextDecoder()
      .decode(await files.promises.readFile(file))
      .replace('<CompileSettings>', '<CompileSettings Template="Yes">');
    await files.writeAll([[file, new TextEncoder().encode(held)]]);
    const project = await openInMemory(dir, files);
    expect(project.unsupported.compileSettings).toEqual(newUnread());
    expect(await compiled(project)).toContain('one words');
    await setCompileChoices(project, { projectTitle: 'Renamed' });
    await saveProject(project);
    expect(new TextDecoder().decode(await files.promises.readFile(file))).toBe(
      held.replace('<ProjectTitle>Before<', '<ProjectTitle>Renamed<'),
    );
  });

  it('changes every option, and leaves what is not given', async () => {
    const { project } = await opened();
    const before = readCompileChoices(project);
    await setCompileChoices(project, {});
    expect(readCompileChoices(project)).toEqual(before);
    const changed = {
      scope: compileScopeSchema.enum.All,
      includeGroupText: true,
      treatAsComplete: !before.treatAsComplete,
      includeSelectionDescendants: !before.includeSelectionDescendants,
      removeComments: true,
      removeAnnotations: true,
      removeFootnotes: true,
      deleteStruckThrough: true,
      removeHyperlinks: true,
      convertLists: true,
      convertLinks: true,
      abbreviatedTitle: 'Short',
      forename: 'Given',
      surname: 'Family',
    };
    await setCompileChoices(project, changed);
    expect(readCompileChoices(project)).toMatchObject(changed);
  });

  it('writes the options of General Options that a project from Scrivener leaves out', async () => {
    const { dir, files, project } = await opened();
    delete project.compileSettings!.projectSettings.options.links;
    const on = {
      removeTrailingWhitespace: true,
      insertBackLinks: true,
      plainBackLinks: true,
      preserveAsRaw: true,
    };
    const off = Object.fromEntries(Object.keys(on).map((key) => [key, false]));
    expect(readCompileChoices(project)).toMatchObject(off);
    await setCompileChoices(project, on);
    await saveProject(project);
    const text = await readTextAsync(files.promises, path.join(dir, 'Settings', 'compile.xml'));
    expect(text).toContain('<TreatPFAsRawMarkup>Yes</TreatPFAsRawMarkup>');
    expect(text).toContain('<InsertBackLinks>Yes</InsertBackLinks>');
    const again = await openInMemory(dir, files);
    expect(readCompileChoices(again)).toMatchObject(on);
    delete again.compileSettings!.projectSettings.options.links;
    await setCompileChoices(again, { plainBackLinks: true });
    await setCompileChoices(again, off);
    expect(readCompileChoices(again)).toMatchObject(off);
  });

  it('writes Convert rich text to MultiMarkdown only once it is set, as Scrivener does', async () => {
    const { dir, files, project } = await opened();
    const file = path.join(dir, 'Settings', 'compile.xml');
    const before = await readTextAsync(files.promises, file);
    expect(readCompileChoices(project)).toMatchObject({
      convertRichText: false,
      escapeSpecialCharacters: true,
    });
    await setCompileChoices(project, { convertRichText: false, escapeSpecialCharacters: true });
    await saveProject(project);
    expect(await readTextAsync(files.promises, file)).toBe(before);
    await setCompileChoices(project, { convertRichText: true });
    await saveProject(project);
    expect(await readTextAsync(files.promises, file)).toContain(
      '<ResampleImages DPI="72">No</ResampleImages>\n            <ConvertRichTextToMMD>Yes</ConvertRichTextToMMD>\n',
    );
    await setCompileChoices(project, { escapeSpecialCharacters: false });
    await saveProject(project);
    expect(await readTextAsync(files.promises, file)).toContain(
      '<ConvertRichTextToMMD DoNotEscape="Yes">Yes</ConvertRichTextToMMD>',
    );
    const again = await openInMemory(dir, files);
    expect(readCompileChoices(again)).toMatchObject({
      convertRichText: true,
      escapeSpecialCharacters: false,
    });
    expect(await compiled(again)).toContain('one words');
    await setCompileChoices(again, { convertRichText: false, escapeSpecialCharacters: true });
    await saveProject(again);
    expect(await readTextAsync(files.promises, file)).toContain(
      '<ConvertRichTextToMMD>No</ConvertRichTextToMMD>',
    );
  });

  it('reads and changes every author, and keeps what the file says of each one', async () => {
    const { project } = await opened({
      compile: (settings: CompileXml) => {
        settings.projectSettings.metadata!.authors = [
          { role: 'aut', name: 'Old' },
          { name: 'Second' },
        ];
      },
    });
    const authors = () => project.compileSettings!.projectSettings.metadata!.authors;
    expect(readCompileChoices(project).author).toBe('Old; Second');
    await setCompileChoices(project, { author: 'New; Second' });
    expect(authors()).toEqual([{ role: 'aut', name: 'New' }, { name: 'Second' }]);
    await setCompileChoices(project, { author: 'Second;New ; Third;' });
    expect(authors()).toEqual([
      { name: 'Second' },
      { role: 'aut', name: 'New' },
      { name: 'Third' },
    ]);
    await setCompileChoices(project, { author: 'New' });
    expect(authors()).toEqual([{ role: 'aut', name: 'New' }]);
    await setCompileChoices(project, { author: '' });
    expect(readCompileChoices(project).author).toBe('');
  });

  it('keeps an author whose name holds a semicolon, where the authors do not change', async () => {
    const { project } = await opened();
    const authors = [{ name: 'Reed; Quill' }];
    project.compileSettings!.projectSettings.metadata!.authors = authors;
    await setCompileChoices(project, { author: 'Reed; Quill' });
    expect(project.compileSettings!.projectSettings.metadata!.authors).toEqual(authors);
  });

  it('keeps each author whole and once, where another author changes', async () => {
    const firm = { role: 'aut', name: 'Reed; Quill' };
    const reed = { role: 'edt', name: 'Reed' };
    expect(await changedAuthors([firm, { name: 'Ann' }], 'Reed; Quill ; Bo')).toEqual([
      firm,
      { name: 'Bo' },
    ]);
    expect(await changedAuthors([reed, firm], 'Reed; Quill; Reed; Quillon')).toEqual([
      firm,
      reed,
      { name: 'Quillon' },
    ]);
    const twins = [
      { role: 'aut', name: 'Ann' },
      { role: 'edt', name: 'Ann' },
    ];
    expect(await changedAuthors(twins, 'Ann; Ann; Ann')).toEqual([...twins, { name: 'Ann' }]);
    expect(await changedAuthors(twins, 'Ann; Bo')).toEqual([twins[0], { role: 'edt', name: 'Bo' }]);
    expect(await changedAuthors([{ role: 'aut', name: '' }], 'Bo')).toEqual([
      { role: 'aut', name: 'Bo' },
    ]);
  });

  it('gives a project with no authors its first', async () => {
    const { project } = await opened();
    project.compileSettings!.projectSettings.metadata!.authors = undefined;
    await setCompileChoices(project, { author: 'First Author' });
    expect(readCompileChoices(project).author).toBe('First Author');
    await setCompileChoices(project, { author: '' });
    project.compileSettings!.projectSettings.metadata!.authors = undefined;
    await setCompileChoices(project, { author: '' });
    expect(readCompileChoices(project).author).toBe('');
  });

  it('reads settings with no metadata, as a template may leave it out, as empty', async () => {
    const { project } = await opened({
      compile: (settings: CompileXml) => {
        delete settings.projectSettings.metadata;
      },
    });
    expect(project.compileSettings!.projectSettings.metadata).toBeUndefined();
    expect(readCompileChoices(project)).toMatchObject({
      projectTitle: '',
      abbreviatedTitle: '',
      author: '',
      forename: '',
      surname: '',
      metadata: [],
    });
  });

  it('turns a filter on for a label, a status or a value, and off', async () => {
    const { project } = await opened();
    const label = { field: 'label', value: '1' } as const;
    const status = { field: 'status', value: '2' } as const;
    const custom = { field: 'custom', fieldId: 'F', value: 'V' } as const;
    const held = { field: 'collection', value: 'C' } as const;
    const kept = { field: 'label', value: '1', keep: true } as const;
    for (const filter of [label, status, custom, held, kept]) {
      await setCompileChoices(project, { filter });
      expect(readCompileChoices(project).filter).toEqual(filter);
    }
    await setCompileChoices(project, { filter: undefined });
    expect(readCompileChoices(project).filter).toBeUndefined();
  });

  it('changes the filter that the project holds, and leaves it on or off as it is', async () => {
    const { project } = await opened();
    await setCompileChoices(project, { filter: { field: 'label', value: '1', keep: true } });
    await setCompileChoices(project, { heldFilter: { field: 'status', value: '2' } });
    expect(readCompileChoices(project).filter).toEqual({ field: 'status', value: '2' });
    await setCompileChoices(project, { filter: undefined });
    await setCompileChoices(project, { heldFilter: { field: 'label', value: '3' } });
    expect(readCompileChoices(project).filter).toBeUndefined();
    expect(project.compileSettings!.projectSettings.content!.filter).toMatchObject({
      state: 'Off',
      type: 'Label',
      label: '3',
      status: '2',
      exclude: true,
    });
  });

  it('turns a filter on the current selection on, round and off, and keeps its type', async () => {
    const filter = { state: 'On' as const, exclude: true, type: 'Selected Documents' };
    const { project } = await opened({ compile: filtered(filter) });
    expect(readCompileChoices(project).filter).toEqual({
      field: 'selection',
      type: 'Selected Documents',
    });
    await setCompileChoices(project, { filter: { field: 'selection', keep: true } });
    expect(readCompileChoices(project).filter).toEqual({
      field: 'selection',
      type: 'Selected Documents',
      keep: true,
    });
    await setCompileChoices(project, { filter: undefined });
    expect(project.compileSettings!.projectSettings.content!.filter).toMatchObject({
      state: 'Off',
      type: 'Selected Documents',
    });
  });

  it('makes a filter on the current selection of the type that Scrivener writes', async () => {
    const { project } = await opened({
      compile: filtered({ state: 'Off', exclude: true, type: 'Label', label: '2' }),
    });
    await setCompileChoices(project, { filter: { field: 'selection', keep: true } });
    expect(project.compileSettings!.projectSettings.content!.filter).toMatchObject({
      state: 'On',
      exclude: false,
      type: 'Selection',
      label: '2',
    });
  });

  it('keeps a filter that a project saved with no value as it is, in a save of another choice', async () => {
    const held = {
      state: 'Off' as const,
      exclude: false,
      type: 'Custom',
      metadataFilterId: 'ready',
    };
    const { dir, files, project } = await opened({ compile: filtered(held) });
    await setCompileChoices(project, { scope: 'All' });
    await saveProject(project);
    const text = await readTextAsync(files.promises, path.join(dir, 'Settings', 'compile.xml'));
    expect(text).toMatch(/<Filter [^>]*MetaDataFilterID="ready"/);
    expect(text).not.toContain('<MetaDataID');
  });

  it('writes a filter on a List field as Scrivener writes it, beside the filter settings it keeps', async () => {
    // A filter that was never on, with the children that Scrivener writes for it.
    const { dir, files, project } = await opened({
      compile: (settings: CompileXml) => {
        settings.projectSettings.content!.filter = {
          state: 'Off',
          exclude: false,
          type: 'Label',
          collectionId: 'C-1',
          label: '-1',
          status: '-1',
        };
      },
    });
    await setCompileChoices(project, {
      filter: { field: 'custom', fieldId: 'platform', value: '0' },
    });
    await saveProject(project);
    const text = await readTextAsync(files.promises, path.join(dir, 'Settings', 'compile.xml'));
    const start = text.indexOf('            <Filter');
    const end = text.indexOf('</Filter>') + '</Filter>'.length;
    // The shape of a filter that Scrivener wrote.
    expect(text.slice(start, end)).toBe(
      [
        '            <Filter State="On" Exclude="Yes" Type="Custom" MetaDataFilterID="platform">',
        '                <CollectionID>C-1</CollectionID>',
        '                <Label>-1</Label>',
        '                <Status>-1</Status>',
        '                <MetaDataID>0</MetaDataID>',
        '            </Filter>',
      ].join('\n'),
    );
  });

  it('says a project never compiled has no choices', async () => {
    const { project } = await opened({ neverCompiled: true });
    await expect(() => setCompileChoices(project, { scope: 'All' })).rejects.toThrow(
      'No compile has run on the project',
    );
    expect(() => readCompileChoices(project)).toThrow('No compile has run on the project');
  });
});

describe('format choices', () => {
  it('reads the layouts a format was given', async () => {
    const { project } = await opened();
    const { layouts, frontMatter } = readFormatChoices(project, await formatOf(project));
    expect(layouts).toMatchObject({ 'T-HEADING': 'L-HEADING', 'T-SECTION': 'L-TEXT' });
    expect(frontMatter).toBeUndefined();
  });

  it('changes a layout, which the compile then uses, and only says it was last used', async () => {
    const { dir, files, project } = await opened();
    const format = await formatOf(project);
    const before = structuredClone(project.compileSettings!.formats);
    project.compileSettings!.lastUsedFormats.mmd = '';
    setFormatChoices(project, format);
    expect(project.compileSettings!.lastUsedFormats.mmd).toBe(format.id);
    expect(project.compileSettings!.formats).toEqual(before);
    setFormatChoices(project, format, { layouts: { 'T-SECTION': 'L-HEADING' } });
    await saveProject(project);
    const xml = await readTextAsync(files.promises, path.join(dir, 'Settings', 'compile.xml'));
    expect(xml).toContain('L-HEADING');
    expect(readFormatChoices(await openInMemory(dir, files), format).layouts).toEqual({
      'T-SECTION': 'L-HEADING',
    });
  });

  it('begins a format with no choices of its own empty, not from the default ones', async () => {
    const { project } = await opened();
    const format = await formatOf(project);
    const file = project.compileSettings!;
    const [first] = file.formats;
    file.formats = [
      {
        ...first!,
        id: 'DEFAULT',
        frontAndBackMatter: { defaultFront: { add: true, folderId: 'A' } },
      },
    ];
    setFormatChoices(project, format, { layouts: { 'T-HEADING': 'L-HEADING' } });
    expect(file.formats[1]).toEqual({
      id: format.id,
      sectionLayouts: [{ typeId: 'T-HEADING', layoutId: 'L-HEADING' }],
    });
    expect(readFormatChoices(project, format)).toEqual({ layouts: { 'T-HEADING': 'L-HEADING' } });
    expect(await compiled(project)).toMatch(/---\n\none words$/);
  });

  it('keeps the choices of a format that has its own', async () => {
    const { project } = await opened();
    const format = await formatOf(project);
    const [own] = project.compileSettings!.formats;
    const before = structuredClone(own!);
    setFormatChoices(project, format, { frontMatter: 'A' });
    expect(own!.sectionLayouts).toEqual(before.sectionLayouts);
    expect(readFormatChoices(project, format).frontMatter).toBe('A');
  });

  it('begins from nothing with no default choices to go by', async () => {
    const { project } = await opened();
    const format = await formatOf(project);
    project.compileSettings!.formats = [];
    setFormatChoices(project, format, { layouts: { 'T-SECTION': 'L-TEXT' } });
    expect(project.compileSettings!.formats).toEqual([
      { id: format.id, sectionLayouts: [{ typeId: 'T-SECTION', layoutId: 'L-TEXT' }] },
    ]);
  });

  it('adds front matter, moves it, and takes it off', async () => {
    const { project } = await opened();
    const format = await formatOf(project);
    setFormatChoices(project, format, { frontMatter: undefined });
    expect(readFormatChoices(project, format).frontMatter).toBeUndefined();
    setFormatChoices(project, format, { frontMatter: 'A' });
    expect(readFormatChoices(project, format).frontMatter).toBe('A');
    setFormatChoices(project, format, { frontMatter: 'B' });
    expect(readFormatChoices(project, format).frontMatter).toBe('B');
    setFormatChoices(project, format, { frontMatter: undefined });
    expect(readFormatChoices(project, format).frontMatter).toBeUndefined();
  });

  it('adds back matter, moves it, and takes it off, keeping its folder as front matter does', async () => {
    const { project } = await opened();
    const format = await formatOf(project);
    setFormatChoices(project, format, { frontMatter: 'F' });
    setFormatChoices(project, format, { backMatter: undefined });
    expect(readFormatChoices(project, format).backMatter).toBeUndefined();
    setFormatChoices(project, format, { backMatter: 'A' });
    expect(readFormatChoices(project, format).backMatter).toBe('A');
    setFormatChoices(project, format, { backMatter: 'B' });
    expect(readFormatChoices(project, format).backMatter).toBe('B');
    setFormatChoices(project, format, { backMatter: undefined });
    expect(readFormatChoices(project, format)).toEqual({
      layouts: expect.any(Object),
      frontMatter: 'F',
    });
    expect(project.compileSettings!.formats[0]!.frontAndBackMatter!.defaultBack!.folderId).toBe(
      'B',
    );
  });

  it('adds back matter, moves it, and takes it off, with no front matter added', async () => {
    const { dir, files, project } = await opened();
    const format = await formatOf(project);
    setFormatChoices(project, format, { backMatter: undefined });
    expect(readFormatChoices(project, format).backMatter).toBeUndefined();
    setFormatChoices(project, format, { backMatter: 'A' });
    await saveProject(project);
    const xml = await readTextAsync(files.promises, path.join(dir, 'Settings', 'compile.xml'));
    expect(xml).toContain(
      '<FrontAndBackMatter>\n                <DefaultBackMatter Add="Yes">A</DefaultBackMatter>',
    );
    expect(readFormatChoices(await openInMemory(dir, files), format)).toMatchObject({
      backMatter: 'A',
    });
    expect(readFormatChoices(await openInMemory(dir, files), format).frontMatter).toBeUndefined();
    setFormatChoices(project, format, { backMatter: 'B' });
    expect(readFormatChoices(project, format).backMatter).toBe('B');
    setFormatChoices(project, format, { backMatter: undefined });
    expect(readFormatChoices(project, format).backMatter).toBeUndefined();
    expect(project.compileSettings!.formats[0]!.frontAndBackMatter!.defaultBack!.folderId).toBe(
      'B',
    );
  });

  it('adds back matter beside the front matter a format has', async () => {
    const { project } = await opened();
    const format = await formatOf(project);
    setFormatChoices(project, format, { frontMatter: 'A' });
    setFormatChoices(project, format, { backMatter: 'B' });
    expect(readFormatChoices(project, format)).toMatchObject({ frontMatter: 'A', backMatter: 'B' });
  });

  it('reads back matter as front matter is read, and writes it back as it was', async () => {
    const { dir, files } = fixtureFiles({ items });
    const file = path.join(dir, 'Settings', 'compile.xml');
    const held = (await readTextAsync(files.promises, file)).replace(
      '</SectionLayouts>\n        </Format>',
      '</SectionLayouts>\n            <FrontAndBackMatter>\n                <DefaultFrontMatter Add="Yes">A</DefaultFrontMatter>\n                <DefaultBackMatter Add="Yes" Lock="Yes">B</DefaultBackMatter>\n            </FrontAndBackMatter>\n        </Format>',
    );
    await files.writeAll([[file, textBytes(held)]]);
    const project = await openInMemory(dir, files);
    expect(project.unsupported.compileSettings).toEqual(newUnread());
    expect(project.compileSettings!.formats[0]!.frontAndBackMatter).toEqual({
      defaultFront: { add: true, folderId: 'A' },
      defaultBack: { add: true, lock: true, folderId: 'B' },
    });
    await setCompileChoices(project, { scope: 'All' });
    await saveProject(project);
    expect(await readTextAsync(files.promises, file)).toBe(
      held.replace('<Content Scope="Included">', '<Content Scope="All">'),
    );
  });

  it('takes the back matter that Scrivener writes alone, and adds front matter beside it', async () => {
    const { dir, files } = fixtureFiles({ items });
    const settings = path.join('Settings', 'compile.xml');
    const scrivener = BACK_ALONE.held().all().get(path.join(BACK_ALONE.dir, settings))!;
    await files.writeAll([[path.join(dir, settings), scrivener]]);
    const project = await openInMemory(dir, files);
    expect(project.unsupported.compileSettings).toEqual(newUnread());
    const choices = project.compileSettings!.formats.find((held) => held.frontAndBackMatter)!;
    const alone = choices.frontAndBackMatter!;
    expect(Object.keys(alone)).toEqual(['defaultBack', 'perFileType']);
    setFormatChoices(
      project,
      { ...(await findFormat(project, 'Fixture Format')), id: choices.id },
      { frontMatter: 'A' },
    );
    expect(choices.frontAndBackMatter).toEqual({
      ...alone,
      defaultFront: { add: true, folderId: 'A' },
    });
  });

  it('stops on a scope that Scrivener does not write, and names the scopes it writes', async () => {
    const { dir, files } = fixtureFiles({ items });
    const file = path.join(dir, 'Settings', 'compile.xml');
    const held = await readTextAsync(files.promises, file);
    await files.writeAll([
      [file, textBytes(held.replace('<Content Scope="Included">', '<Content Scope="Some">'))],
    ]);
    const unknown = await openInMemory(dir, files);
    expect(() => readCompileChoices(unknown)).toThrow(
      new UnsupportedError(
        'Some as the scope of the compile',
        'Set it to Included, Excluded or All',
      ),
    );
  });

  it('locks the front matter to MultiMarkdown, with the folder that it has, and unlocks it', async () => {
    const { dir, files, project } = await opened();
    const format = await formatOf(project);
    setFormatChoices(project, format, { frontMatter: 'A' });
    expect(readFormatChoices(project, format)).not.toHaveProperty('lockFrontMatter');
    setFormatChoices(project, format, { lockFrontMatter: true });
    setFormatChoices(project, format, { frontMatter: 'NEW' });
    expect(readFormatChoices(project, format)).toMatchObject({
      frontMatter: 'NEW',
      lockFrontMatter: true,
    });
    await saveProject(project);
    const text = await readTextAsync(files.promises, path.join(dir, 'Settings', 'compile.xml'));
    const held = text.slice(text.indexOf('<FrontAndBackMatter>'));
    expect(held.slice(0, held.indexOf('</FrontAndBackMatter>')).replaceAll(/\s*\n\s*/g, '')).toBe(
      '<FrontAndBackMatter><DefaultFrontMatter Add="Yes">A</DefaultFrontMatter><PerFileTypeSettings><mmd><Front Add="Yes" Lock="Yes">NEW</Front></mmd></PerFileTypeSettings>',
    );
    setFormatChoices(project, format, { lockFrontMatter: false });
    // The folder is again the one that each file type without a lock takes.
    const unlocked = readFormatChoices(project, format);
    expect(unlocked.frontMatter).toBe('A');
    expect(unlocked).not.toHaveProperty('lockFrontMatter');
    expect(project.compileSettings!.formats.at(-1)!.frontAndBackMatter).toEqual({
      defaultFront: { add: true, folderId: 'A' },
    });
  });

  it('locks and unlocks the back matter as Scrivener writes it, apart from the front matter', async () => {
    const { dir, files, project } = await opened();
    const format = await formatOf(project);
    delete project.compileSettings!.formats.find(({ id }) => id === format.id)?.frontAndBackMatter;
    setFormatChoices(project, format, { backMatter: 'A' });
    expect(readFormatChoices(project, format)).not.toHaveProperty('lockBackMatter');
    setFormatChoices(project, format, { lockBackMatter: true, backMatter: 'NEW' });
    const locked = readFormatChoices(project, format);
    expect(locked).toMatchObject({ backMatter: 'NEW', lockBackMatter: true });
    expect(locked).not.toHaveProperty('lockFrontMatter');
    setFormatChoices(project, format, { lockBackMatter: true });
    expect(readFormatChoices(project, format)).toEqual(locked);
    await saveProject(project);
    const text = await readTextAsync(files.promises, path.join(dir, 'Settings', 'compile.xml'));
    const held = text.slice(text.indexOf('<FrontAndBackMatter>'));
    expect(held.slice(0, held.indexOf('</FrontAndBackMatter>')).replaceAll(/\s*\n\s*/g, '')).toBe(
      '<FrontAndBackMatter><DefaultBackMatter Add="Yes">A</DefaultBackMatter><PerFileTypeSettings><mmd><Back Add="Yes" Lock="Yes">NEW</Back></mmd></PerFileTypeSettings>',
    );
    setFormatChoices(project, format, { lockFrontMatter: true });
    setFormatChoices(project, format, { lockBackMatter: false });
    const unlocked = readFormatChoices(project, format);
    expect(unlocked).toMatchObject({ backMatter: 'A', lockFrontMatter: true });
    expect(unlocked).not.toHaveProperty('lockBackMatter');
  });

  it('locks front matter that is off, and keeps the lock of another file type', async () => {
    const { project } = await opened();
    const format = await formatOf(project);
    setFormatChoices(project, format, { lockFrontMatter: false });
    setFormatChoices(project, format, { lockFrontMatter: true });
    const locked = readFormatChoices(project, format);
    expect(locked.lockFrontMatter).toBe(true);
    expect(locked).not.toHaveProperty('frontMatter');
    const fileTypes = () =>
      project.compileSettings!.formats.at(-1)!.frontAndBackMatter!.perFileType!;
    const pdf = { front: { add: true, folderId: 'P' } };
    fileTypes().pdf = pdf;
    fileTypes().mmd!.front!.lock = false;
    setFormatChoices(project, format, { lockFrontMatter: true });
    expect(fileTypes().mmd!.front!.lock).toBe(true);
    setFormatChoices(project, format, { lockFrontMatter: false });
    expect(fileTypes()).toEqual({ pdf });
  });

  it('starts the lock from the default, not from an unlocked folder that the file type keeps', async () => {
    const { project } = await opened();
    const format = await formatOf(project);
    setFormatChoices(project, format, { frontMatter: 'A' });
    const matter = project.compileSettings!.formats.at(-1)!.frontAndBackMatter!;
    matter.perFileType = { mmd: { front: { add: true, folderId: 'OLD' } } };
    expect(readFormatChoices(project, format).frontMatter).toBe('A');
    setFormatChoices(project, format, { lockFrontMatter: true });
    expect(readFormatChoices(project, format)).toMatchObject({
      frontMatter: 'A',
      lockFrontMatter: true,
    });
  });

  it("uses MultiMarkdown's own front matter when the format keeps one", async () => {
    const { project } = await opened();
    const format = await formatOf(project);
    const [choices] = project.compileSettings!.formats;
    const front = { add: true, lock: true, folderId: 'OLD' };
    choices!.frontAndBackMatter = {
      defaultFront: { add: false, folderId: 'KEPT' },
      perFileType: { mmd: { front } },
    };
    setFormatChoices(project, format, { frontMatter: 'NEW' });
    expect(front.folderId).toBe('NEW');
    expect(choices!.frontAndBackMatter.defaultFront?.folderId).toBe('KEPT');
  });

  it("goes by the format's own front matter where MultiMarkdown's is not locked to it", async () => {
    const { project } = await opened();
    const format = await formatOf(project);
    const [choices] = project.compileSettings!.formats;
    const front = { add: true, folderId: 'OLD' };
    choices!.frontAndBackMatter = {
      defaultFront: { add: true, folderId: 'KEPT' },
      perFileType: { mmd: { front } },
    };
    expect(readFormatChoices(project, format)).toMatchObject({ frontMatter: 'KEPT' });
    setFormatChoices(project, format, { frontMatter: 'NEW' });
    expect(front.folderId).toBe('OLD');
    expect(choices!.frontAndBackMatter.defaultFront?.folderId).toBe('NEW');
  });

  it('writes the back matter that is locked to MultiMarkdown, and keeps it when the front unlocks', async () => {
    const { project } = await opened();
    const format = await formatOf(project);
    const [choices] = project.compileSettings!.formats;
    const back = { add: true, lock: true, folderId: 'OLD' };
    choices!.frontAndBackMatter = {
      defaultFront: { add: true, folderId: 'KEPT' },
      defaultBack: { add: true, folderId: 'KEPT' },
      perFileType: { mmd: { back } },
    };
    expect(readFormatChoices(project, format)).toMatchObject({ backMatter: 'OLD' });
    setFormatChoices(project, format, { backMatter: 'NEW', lockFrontMatter: true });
    expect(back.folderId).toBe('NEW');
    expect(choices!.frontAndBackMatter.defaultBack!.folderId).toBe('KEPT');
    setFormatChoices(project, format, { lockFrontMatter: false });
    expect(choices!.frontAndBackMatter.perFileType).toEqual({ mmd: { back } });
  });
});
