import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { listFormats } from './compile-format.ts';
import { compileModel } from './compile.ts';
import { readFormatDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import { newStyleDesign } from './new-layout-design.ts';
import { duplicateLayoutDesign, newLayoutDesign } from './new-layout-design.ts';
import {
  addFormatStyle,
  deleteFormat,
  duplicateFormat,
  sectionTypeUses,
  keptLevels,
  setSectionTypes,
} from './format-manage.ts';
import { heldFixture } from '../../test/held-fixture.ts';
import { removeSectionType } from '../binder/list-names.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { ITEMS, opened, formatOf, types } from '../../test/format-design-project.ts';
import { emptyMetadata } from '../binder/binder-item.ts';

/** An item's metadata with a section type of its own, and one for the items in it. */
const typed = (id: string, childDefault: string) => ({
  ...emptyMetadata(),
  custom: {},
  sectionType: { id, childDefault },
});

describe('a format with little in it', () => {
  it('sets meanings on a format with no MultiMarkdown settings', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    delete found.model.mmd;
    await setFormatDesign(project, found, { usePandocSyntax: true });
    expect(readFormatDesign(found).usePandocSyntax).toBe(true);
  });

  it('sets the choices of Document Title Links, and starts the pane where there is none', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    delete found.model.titleLinks;
    const links = {
      updateTitleLinks: false,
      titleLinksPrefixOnly: true,
      titleLinksExcludeSuffix: true,
      titleLinksOverrideSeparator: true,
      titleLinksSeparator: ' - ',
      titleLinksNewlinesOnly: true,
    };
    await setFormatDesign(project, found, links);
    expect(readFormatDesign(found)).toMatchObject(links);
    await setFormatDesign(project, found, { titleLinksPrefixOnly: false });
    expect(readFormatDesign(found)).toMatchObject({ ...links, titleLinksPrefixOnly: false });
  });

  it('sets the text at the end of each line of a style', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const { styles } = readFormatDesign(found);
    const [first, ...rest] = styles;
    await setFormatDesign(project, found, { styles: [{ ...first!, paraSuffix: '!' }, ...rest] });
    expect(readFormatDesign(found).styles[0]!.paraSuffix).toBe('!');
  });

  it('reads metadata with no key', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    found.model.mmd = { metadata: [{ value: 'alone' }] };
    expect(readFormatDesign(found).metadata).toEqual([{ key: '', value: 'alone' }]);
  });

  it('sets one formatting option, keeping or starting the other', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    delete found.model.formattingOptions;
    await setFormatDesign(project, found, { includeSubtitles: true });
    expect(found.model.formattingOptions).toEqual({
      notesBeforeText: true,
      includeSubtitles: true,
    });
    delete found.model.formattingOptions;
    await setFormatDesign(project, found, { notesBeforeText: true });
    expect(readFormatDesign(found).includeSubtitles).toBe(false);
    await setFormatDesign(project, found, { includeSubtitles: true });
    await setFormatDesign(project, found, { includeSubtitles: false });
    expect(found.model.formattingOptions).toEqual({
      notesBeforeText: true,
      includeSubtitles: false,
    });
  });
});

describe('the last format', () => {
  it('stays: a project needs one to compile with', async () => {
    const { dir, files } = fixtureFiles({ items: ITEMS });
    const project = await openInMemory(dir, files);
    await expect(async () => {
      await deleteFormat(project, await formatOf(project));
    }).rejects.toThrow('needs a format');
  });
});

describe('a format given a new name', () => {
  it('moves to the file of that name, leaving none under the old one', async () => {
    const { dir, files, project } = await opened();
    const found = await formatOf(project);
    const old = found.file;
    await setFormatDesign(project, found, { name: 'Pa/ges' });
    expect(found).toMatchObject({ name: 'Pa/ges', renamedFrom: old });
    const { written, removed } = await saveProject(project, { formats: [found] });
    expect(removed).toEqual([old]);
    expect(written).toContain(path.join(path.dirname(old), 'Pa-ges.scrformat'));
    expect(found).not.toHaveProperty('renamedFrom');
    const again = await openInMemory(dir, files);
    const own = await listFormats(again);
    expect(own.map(({ name, file }) => [name, path.basename(file)])).toEqual([
      ['Pa/ges', 'Pa-ges.scrformat'],
    ]);
    expect(await compileModel(await readModel(again))).toContain('one');
  });

  it('goes back to its own file when it is named as it was before a save', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const old = found.file;
    await setFormatDesign(project, found, { name: 'Pages' });
    await setFormatDesign(project, found, { name: 'More Pages' });
    expect(found.renamedFrom).toBe(old);
    await setFormatDesign(project, found, { name: path.basename(old, '.scrformat') });
    expect(found).not.toHaveProperty('renamedFrom');
    expect((await saveProject(project, { formats: [found] })).removed).toEqual([]);
  });

  it('cannot take the name or the file of another format', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    await saveProject(project, { formats: [await duplicateFormat(project, found, 'Co/py')] });
    const [first] = (await listFormats(project)).filter(({ name }) => name !== 'Co/py');
    await expect(async () => {
      await setFormatDesign(project, first!, { name: 'Co/py' });
    }).rejects.toThrow('The project already has a format "Co/py".');
    await expect(async () => {
      await setFormatDesign(project, first!, { name: 'Co-py' });
    }).rejects.toThrow('The project already has a format "Co-py".');
  });
});

describe('a copy of a format', () => {
  it('is written beside the others, goes by the same choices, and is used next', async () => {
    const { dir, files, project } = await opened();
    const copy = await duplicateFormat(project, await formatOf(project), 'My/Copy');
    await saveProject(project, { formats: [copy] });
    const again = await openInMemory(dir, files);
    expect((await listFormats(again)).map(({ name }) => name)).toContain('My/Copy');
    expect(copy.file).toContain('My-Copy.scrformat');
    const model = await readModel(again);
    expect(model.format.name).toBe('My/Copy');
    expect(await compileModel(model)).toContain('one');
  });

  it('is not the file a renamed format leaves behind', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    await setFormatDesign(project, found, { name: 'Pages' });
    expect(await duplicateFormat(project, found, 'More Pages')).not.toHaveProperty('renamedFrom');
  });

  it('needs no choices to copy, nor compile settings', async () => {
    const { project } = await opened();
    project.compileSettings!.formats = [];
    expect((await duplicateFormat(project, await formatOf(project), 'A')).id).toBeTruthy();
    project.compileSettings = undefined;
    expect((await duplicateFormat(project, await formatOf(project), 'B')).name).toBe('B');
  });
});

describe('what the format design refuses', () => {
  it('refuses a layout only the default choices use', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const [own] = project.compileSettings!.formats;
    own!.id = 'DEFAULT';
    const { layouts } = readFormatDesign(found);
    await expect(async () => {
      await setFormatDesign(project, found, { layouts: layouts.slice(1) });
    }).rejects.toThrow('still used');
  });

  it('removes a layout from a project never compiled', async () => {
    const { project } = await opened({ neverCompiled: true });
    const found = await formatOf(project);
    const { layouts } = readFormatDesign(found);
    await setFormatDesign(project, found, { layouts: layouts.slice(1) });
    expect(readFormatDesign(found).layouts).toHaveLength(1);
  });

  it('takes a section type left following the structure as no use of one', async () => {
    const { project } = await opened();
    const { definitions, levels } = types(project);
    const item = project.binder[0]!.children[0]!;
    item.metadata = { ...emptyMetadata(), ...item.metadata, custom: {}, sectionType: { id: '' } };
    setSectionTypes(project, { definitions: definitions.slice(1), levels });
    expect(types(project).definitions).toHaveLength(definitions.length - 1);
  });

  it('keeps each level row of a removed type, with the type of the row above', async () => {
    const { project } = await opened();
    const { definitions } = types(project);
    const [first, second] = definitions.map(({ id }) => id);
    setSectionTypes(project, {
      definitions: definitions.slice(1),
      levels: { folders: [first!], containers: [second!, first!, first!], files: [first!] },
    });
    expect(types(project).levels).toEqual({
      folders: [second],
      containers: [second, second, second],
      files: [second],
    });
  });

  it('takes only the types that the change removes off levels, items and formats', async () => {
    const { project } = await opened();
    const { definitions } = types(project);
    const [first, second] = definitions.map(({ id }) => id);
    const [one, other] = project.binder[0]!.children;
    one!.metadata = typed('UNLISTED', first!);
    other!.metadata = typed(first!, 'UNLISTED');
    project.sectionTypes.levels.files = ['UNLISTED', first!];
    const format = project.compileSettings!.formats[0]!;
    format.sectionLayouts = [first!, 'UNLISTED'].map((typeId) => ({
      typeId,
      layoutId: 'L',
      name: 'Layout',
    }));
    setSectionTypes(project, { definitions: definitions.slice(1), levels: types(project).levels });
    expect(types(project).levels.files).toEqual(['UNLISTED', second]);
    expect(one!.metadata.sectionType).toEqual({ id: 'UNLISTED' });
    expect(other!.metadata.sectionType).toEqual({ id: '', childDefault: 'UNLISTED' });
    expect(format.sectionLayouts.map(({ typeId }) => typeId)).toEqual(['UNLISTED']);
  });

  it('refuses a copy that would land on another format', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    await expect(() => duplicateFormat(project, found, 'Fixture Format')).rejects.toThrow(
      'already has',
    );
    await expect(() => duplicateFormat(project, found, 'Fixture/Format')).rejects.toThrow(
      'already has',
    );
  });

  it('deletes a format, leaving what was last used alone unless it was this one', async () => {
    const { dir, files, project } = await opened();
    const found = await formatOf(project);
    const copy = await duplicateFormat(project, found, 'Copy');
    await saveProject(project, { formats: [copy] });
    const again = await openInMemory(dir, files);
    const [first, second] = await listFormats(again);
    const last = () => again.compileSettings!.lastUsedFormats.mmd;
    const other = first!.id === last() ? second! : first!;
    const lastBefore = last();
    await deleteFormat(again, other);
    expect(last()).toBe(lastBefore);
    const used = (await listFormats(again)).find(({ id }) => id === lastBefore)!;
    again.compileSettings!.lastUsedFormats.mmd = used.id;
    await deleteFormat(again, used);
    expect(last()).not.toBe(lastBefore);
    await saveProject(again, { removedFormats: [other] });
    expect((await listFormats(await openInMemory(dir, files))).map(({ id }) => id)).not.toContain(
      other.id,
    );
  });

  it('deletes a format in a project never compiled', async () => {
    const { project } = await opened({ neverCompiled: true });
    const found = await formatOf(project);
    const copy = await duplicateFormat(project, found, 'Copy');
    await saveProject(project, { formats: [copy] });
    await deleteFormat(project, copy);
    expect(project.compileSettings).toBeUndefined();
  });

  it('adds a style for a format, and to the project once', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    const before = project.styles.length;
    addFormatStyle(project, found, 'Aside', 'Para');
    addFormatStyle(project, found, 'Aside', 'Char');
    expect(project.styles).toHaveLength(before + 1);
  });

  it('copies a layout under a new name and ID, and keeps raw markup on a style', async () => {
    const layout = newLayoutDesign('One');
    expect(duplicateLayoutDesign(layout)).toMatchObject({ name: 'One copy', titles: true });
    expect(duplicateLayoutDesign(layout).id).not.toBe(layout.id);
    const { project } = await opened();
    const found = await formatOf(project);
    const raw = { ...newStyleDesign('Raw', 'Para'), rawMarkup: true };
    await setFormatDesign(project, found, { styles: [raw] });
    expect(readFormatDesign(found).styles[0]?.rawMarkup).toBe(true);
  });
});

describe('a format name a disk that ignores case takes for another', () => {
  it('is refused for a copy, by its name or by its file', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    await expect(() => duplicateFormat(project, found, 'fixture format')).rejects.toThrow(
      'The project already has a format "fixture format".',
    );
    await expect(() => duplicateFormat(project, found, 'FIXTURE/FORMAT')).rejects.toThrow(
      'The project already has a format "FIXTURE/FORMAT".',
    );
    expect(found.name).toBe('Fixture Format');
  });

  it('is refused for a new name, and the format keeps the one it had', async () => {
    const { project } = await opened();
    await saveProject(project, {
      formats: [await duplicateFormat(project, await formatOf(project), 'Co/py')],
    });
    const [first] = (await listFormats(project)).filter(({ name }) => name !== 'Co/py');
    const { name, file } = first!;
    await expect(async () => {
      await setFormatDesign(project, first!, { name: 'co/py' });
    }).rejects.toThrow('The project already has a format "co/py".');
    await expect(async () => {
      await setFormatDesign(project, first!, { name: 'CO-PY' });
    }).rejects.toThrow('The project already has a format "CO-PY".');
    expect(first).toMatchObject({ name, file });
  });

  it('is its own to take: a format can change the capitals of its name', async () => {
    const { dir, files, project } = await opened();
    const found = await formatOf(project);
    await setFormatDesign(project, found, { name: 'FIXTURE FORMAT' });
    await saveProject(project, { formats: [found] });
    expect((await listFormats(await openInMemory(dir, files))).map(({ name }) => name)).toContain(
      'FIXTURE FORMAT',
    );
  });
});

describe('a format with no name', () => {
  it.each(['', '  '])('is refused, for a new name or a copy: "%s"', async (blank) => {
    const { project } = await opened();
    const found = await formatOf(project);
    await expect(async () => {
      await setFormatDesign(project, found, { name: blank });
    }).rejects.toThrow('A format needs a name.');
    await expect(() => duplicateFormat(project, found, blank)).rejects.toThrow(
      'A format needs a name.',
    );
    expect(found).toMatchObject({ name: 'Fixture Format' });
    expect(found).not.toHaveProperty('renamedFrom');
  });
});

describe('the levels of the structure', () => {
  it('keep the last of a kind, and a kind with none stays so', async () => {
    const { project } = await opened();
    const { definitions, levels } = types(project);
    expect(() => {
      setSectionTypes(project, { definitions, levels: { ...levels, containers: [] } });
    }).toThrow('The last level of a kind stays.');
    expect(types(project).levels).toEqual(levels);
    project.sectionTypes.levels.containers = [];
    setSectionTypes(project, { definitions, levels: { ...levels, containers: [] } });
    expect(types(project).levels.containers).toEqual([]);
  });

  it('give each row whose type goes the first type left', () => {
    const gone = new Set(['A']);
    expect(keptLevels(['A', 'B', 'A', 'C'], ['C', 'B'], gone)).toEqual(['C', 'B', 'C', 'C']);
    expect(keptLevels(['A', 'A'], ['C', 'D'], gone)).toEqual(['C', 'C']);
    expect(keptLevels([], ['C'], gone)).toEqual([]);
  });

  it('keep a type that the project never listed', () => {
    const gone = new Set(['A']);
    expect(keptLevels(['UNLISTED', 'A', 'B'], ['B'], gone)).toEqual(['UNLISTED', 'B', 'B']);
    expect(keptLevels(['UNLISTED', 'A'], [], gone)).toEqual(['UNLISTED']);
  });

  it('are as Scrivener wrote them, once it deleted the types of two rows', async () => {
    const { dir, held } = heldFixture('scrivener-sitting/sitting-3.scriv');
    const project = await openInMemory(dir, held());
    for (const name of ['F1', 'D3']) {
      removeSectionType(project, name);
    }
    const files = held();
    await heldFixture('sitting-results/levels/types-deleted').putIn(files, dir);
    expect(types(project)).toEqual(types(await openInMemory(dir, files)));
  });

  it('go only when no type is left', async () => {
    expect(keptLevels(['A', 'B'], [], new Set(['A', 'B']))).toEqual([]);
    const { project } = await opened();
    setSectionTypes(project, {
      definitions: [],
      levels: { folders: [], containers: [], files: [] },
    });
    expect(types(project).levels).toEqual({ folders: [], containers: [], files: [] });
  });
});

describe('what uses a section type', () => {
  it('counts the items given it by hand, and the formats that lay it out', async () => {
    const { project } = await opened();
    const [heading, section] = types(project).definitions;
    const [first, second] = project.binder[0]!.children;
    first!.metadata = {
      ...emptyMetadata(),
      ...first!.metadata,
      custom: {},
      sectionType: { id: heading!.id },
    };
    second!.metadata = {
      ...emptyMetadata(),
      ...second!.metadata,
      custom: {},
      sectionType: { id: '', childDefault: heading!.id },
    };
    const formats = project.compileSettings!.formats.filter(({ sectionLayouts }) =>
      sectionLayouts.some(({ typeId }) => typeId === section!.id),
    );
    expect(formats.length).toBeGreaterThan(0);
    const uses = sectionTypeUses(project);
    expect(uses.items).toEqual({ [heading!.id]: 2 });
    expect(uses.formats[section!.id]).toBe(formats.length);
  });

  it('counts none in a project never compiled', async () => {
    const { project } = await opened({ neverCompiled: true });
    expect(sectionTypeUses(project)).toEqual({ items: {}, formats: {} });
  });
});
