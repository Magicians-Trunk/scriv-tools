import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles, fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { readText } from './compile.ts';
import { readTextAsync as readFile, textBytes } from '../project/files.ts';
import { memoryFiles } from '../project/memory-files.ts';
import { readModel } from '../project/model.ts';
import { findItem, indexBinder, openInMemory } from '../project/project.ts';
import {
  compileProject,
  ITEMS,
  compile,
  assigned,
  include,
  filtered,
} from '../../test/compile-project.ts';
import { settingLabel } from './register/setting-stop.ts';

describe('includes', () => {
  it("puts a linked document's compiled text where a link reads <$include>", async () => {
    const output = await compile({
      items: [
        { id: 'A', title: 'A', text: `before ${include('B')} after` },
        { id: 'B', title: 'B', text: 'included <$Scr_Cs::0>text<!$Scr_Cs::0>', include: false },
      ],
    });
    expect(output).toContain('before included text after');
  });

  it('stops on a document that includes itself', async () => {
    await expect(() =>
      compile({ items: [{ id: 'A', title: 'A', text: include('A') }] }),
    ).rejects.toThrow(
      'Unsupported: a document that includes itself in "A" (A). Take out the include that names the document itself',
    );
  });
});

describe('compile errors', () => {
  it('name the item for other errors too, unchanged otherwise', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text: 'x' }] });
    const rtf = path.join(dir, 'Files', 'Data', 'A', 'content.rtf');
    const held = [...files.all()].filter(([file]) => file !== rtf);
    const project = await openInMemory(dir, memoryFiles(held, [rtf]));
    await expect(() => compileProject(project)).rejects.toThrow(
      `scriv-tools did not read in the bytes of ${rtf}.`,
    );
  });

  it('compile a document with no paragraphs, as text and as the metadata document, to nothing', async () => {
    const project = await fixtureProject({
      items: [
        { id: 'M', title: 'Meta-data', text: '' },
        { id: 'A', title: 'A', text: '' },
      ],
    });
    expect(
      await readText(await readModel(project), findItem(indexBinder(project.binder), 'A')),
    ).toBe('');
    expect(await compileProject(project)).not.toContain('Meta-data');
  });

  it('leave <$custom> with no field name as written', async () => {
    const project = await fixtureProject({ items: [{ id: 'A', title: 'A', text: '[<$custom>]' }] });
    expect(
      await readText(await readModel(project), findItem(indexBinder(project.binder), 'A')),
    ).toBe('[<$custom>]');
  });
});

describe('compile stops', () => {
  it.each([
    [
      'a compile contents filter',
      { compile: filtered({ state: 'On', exclude: false, type: 'Label' }) },
      `${settingLabel('contents/filter-label')}: compile contents filter on Label. Choose a label for the contents filter, or turn the filter off`,
    ],
    [
      'a regular expression JavaScript cannot read',
      {
        compile: ({ projectSettings }) =>
          void (projectSettings.replacements = [{ regex: true, replace: '(', with: '' }]),
      },
      `${settingLabel('replacements/project-regex')}: regular expression (: a group that does not close. Change the pattern of the replacement, so that it leaves out that part`,
    ],
    [
      'a regular expression that takes too long on a text',
      {
        items: [{ id: 'A', title: 'A', text: `${'a'.repeat(40)}!` }],
        compile: ({ projectSettings }) =>
          void (projectSettings.replacements = [{ regex: true, replace: '(a+)+$', with: 'b' }]),
      },
      `${settingLabel('replacements/project-regex')}: regular expression (a+)+$: a repeat that takes too many steps to match. Change the pattern of the replacement, so that it leaves out that part`,
    ],
    [
      "a regular expression of the format's that JavaScript cannot read",
      {
        format: (format) => void (format.replacements = [{ regex: true, replace: '(', with: '' }]),
      },
      `${settingLabel('replacements/format-regex')}: regular expression (: a group that does not close.`,
    ],
    [
      'a filter with no value to leave out',
      { compile: filtered({ state: 'On', exclude: true, type: 'Status' }) },
      `${settingLabel('contents/filter-status')}: compile contents filter on Status. Choose a status for the contents filter, or turn the filter off`,
    ],
    [
      'a filter on a custom field it does not name',
      { compile: filtered({ state: 'On', exclude: true, type: 'Custom', metadataId: '0' }) },
      `${settingLabel('contents/filter-list')}: compile contents filter on Custom. Choose a custom field for the contents filter, or turn the filter off`,
    ],
    [
      'a filter on a collection',
      { compile: filtered({ state: 'On', exclude: true, type: 'Collection' }) },
      `${settingLabel('contents/filter-collection')}: compile contents filter on Collection. Choose a collection for the contents filter, or turn the filter off`,
    ],
    [
      'a layout that the format does not hold',
      { compile: (settings) => void (assigned(settings)[1]!.layoutId = 'TEXT-SECTION') },
      `${settingLabel('section-types/layout')}: the section layout TEXT-SECTION, which the format does not hold. Give the section type one of the format's own layouts, with \`scriv-tools format assign\``,
    ],
    [
      'the Draft folder itself as front matter',
      {
        compile: (settings) =>
          void (settings.formats[0]!.frontAndBackMatter = {
            defaultFront: { add: true, folderId: 'DRAFT' },
          }),
      },
      'the Draft folder itself as front matter. Choose another folder as the front matter',
    ],
    [
      'the Draft folder itself as back matter',
      {
        compile: (settings) =>
          void (settings.formats[0]!.frontAndBackMatter = {
            defaultFront: { folderId: '' },
            defaultBack: { add: true, folderId: 'DRAFT' },
          }),
      },
      'the Draft folder itself as back matter. Choose another folder as the back matter',
    ],
    [
      'one folder as both front and back matter',
      {
        topLevel: [{ id: 'FM', title: 'Appendix', type: 'Folder', children: [] }],
        compile: (settings) =>
          void (settings.formats[0]!.frontAndBackMatter = {
            defaultFront: { add: true, folderId: 'FM' },
            defaultBack: { add: true, folderId: 'FM' },
          }),
      },
      'the folder “Appendix” as both front and back matter. Choose another folder as the front matter or the back matter',
    ],
    [
      'media in the Draft folder',
      { items: [{ id: 'M', type: 'Other', title: 'Pic' }] },
      'media items in the Draft folder in "Pic" (M). Move the media items out of the Draft folder, or leave them out of the compile',
    ],
    [
      'a PDF in the Draft folder',
      { items: [{ id: 'P', type: 'PDF', title: 'Spec' }] },
      'media items in the Draft folder in "Spec" (P)',
    ],
  ] satisfies [string, Partial<FixtureOptions>, string][])(
    'on %s',
    async (_name, options, feature) => {
      await expect(async () =>
        compileProject(await fixtureProject({ items: ITEMS, ...options })),
      ).rejects.toThrow(`Unsupported: ${feature}`);
    },
  );

  it.each([
    ['<Filter', '<Group/><Filter', 'a Group element in Content'],
    ['<PDF>', '<Mystery/><PDF>', 'a Mystery element in Options'],
    [
      '</SectionLayouts>\n        </Format>',
      '</SectionLayouts><FrontAndBackMatter><DefaultFrontMatter/><PerFileTypeSettings><mmd><Front/><Middle Add="Yes">M</Middle></mmd></PerFileTypeSettings></FrontAndBackMatter></Format>',
      'a Middle element in mmd',
    ],
  ])('on compile settings it does not know: %s', async (from, to, feature) => {
    const { dir, files } = fixtureFiles({ items: ITEMS });
    const file = path.join(dir, 'Settings', 'compile.xml');
    const xml = await readFile(files.promises, file);
    expect(xml).toContain(from);
    await files.writeAll([[file, textBytes(xml.replace(from, to))]]);
    await expect(async () => compileProject(await openInMemory(dir, files))).rejects.toThrow(
      `Unsupported: compile settings with ${feature}`,
    );
  });

  it('when the project was never compiled, or has no Draft folder', async () => {
    await expect(() => compile({ neverCompiled: true })).rejects.toThrow(
      'No compile has run on the project',
    );
    await expect(() =>
      compile({ compile: (settings) => void (settings.lastUsedFormats = {}) }),
    ).rejects.toThrow('the last used format (none)');
    await expect(() =>
      compile({ scrivx: (scrivx) => void (scrivx.binder[0]!.type = 'Folder') }),
    ).rejects.toThrow('The project has no Draft folder.');
  });
});
