import { compileModel } from '../compile/compile.ts';
import type { CompileFilter } from '../compile/compile-settings.ts';
import { describe, expect, it } from 'vite-plus/test';
import { ITEMS } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { TARGET_FILE_FIELD } from '../compile/target-file.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { layoutStepId, scrivenerSteps, sectionTypesInUse } from './scrivener-steps.ts';
import { STEP_TYPES } from './step-types.ts';

const modelOf = async (options: Partial<FixtureOptions> = {}) =>
  readModel(await fixtureProject({ items: ITEMS, ...options }));

/** The settings of the step of this ID. */
const settingsOf = async (model: ScrivenerModel, id: string) =>
  (await scrivenerSteps(model)).find((step) => step.id === id)!.settings;

describe('scrivenerSteps', () => {
  it("gives the steps after Source in Scrivener's order, with a layout step for each section type in use", async () => {
    const steps = await scrivenerSteps(await modelOf());
    expect([...new Set(steps.map(({ type }) => type))]).toEqual(STEP_TYPES.slice(1));
    expect(steps.filter(({ type }) => type === 'layout').map(({ id }) => id)).toEqual([
      layoutStepId('T-HEADING'),
      layoutStepId('T-SECTION'),
    ]);
    expect(await settingsOf(await modelOf(), layoutStepId('T-HEADING'))).toEqual({
      sectionType: 'T-HEADING',
      layout: 'L-HEADING',
      ownText: true,
    });
  });

  it('gives a layout step to a section type whose documents the filter leaves out, after those in use', async () => {
    const model = await modelOf();
    model.settings.filter = { field: 'label', value: 'none', keep: true };
    const layouts = (await scrivenerSteps(model)).filter(({ type }) => type === 'layout');
    expect(layouts.map(({ id }) => id)).toEqual([
      layoutStepId('T-HEADING'),
      layoutStepId('T-SECTION'),
    ]);
    expect(await sectionTypesInUse(model)).toEqual([]);
  });

  it.each<[string, CompileFilter]>([
    ['the current selection', { field: 'selection', keep: true }],
    ['a search with no text', { field: 'collection', value: 'S', keep: true }],
  ])('gives the steps where a filter on %s stops the compile', async (_name, filter) => {
    const model = await modelOf();
    model.project.collections.push({
      id: 'S',
      type: 'SavedSearch',
      title: 'Found',
      color: [0, 0, 0],
    });
    const steps = await scrivenerSteps(model);
    const filtered = await scrivenerSteps({ ...model, settings: { ...model.settings, filter } });
    expect(filtered.map(({ id }) => id)).toEqual(steps.map(({ id }) => id));
    await expect(
      compileModel({ ...model, settings: { ...model.settings, filter } }),
    ).rejects.toThrow('Unsupported');
  });

  it('gives on what stops the read of a document that a filter searches', async () => {
    const model = await modelOf();
    model.project.collections.push({
      id: 'S',
      type: 'SavedSearch',
      title: 'Found',
      color: [0, 0, 0],
      searchSettings: {
        operator: 'Any',
        type: 'Text',
        caseSensitive: false,
        ignoreDiacritics: false,
        search: 'word',
      },
    });
    model.settings.filter = { field: 'collection', value: 'S' };
    model.documents.promises.text = () => Promise.reject(new Error('The disk is gone.'));
    await expect(scrivenerSteps(model)).rejects.toThrow('The disk is gone.');
  });

  it('gives a section type that no document takes a layout step that says so, after the others', async () => {
    const model = await modelOf();
    const { definitions } = model.project.sectionTypes;
    definitions.unshift({ ...definitions[0]!, id: 'T-UNUSED', name: 'Unused' });
    const layouts = (await scrivenerSteps(model)).filter(({ type }) => type === 'layout');
    expect(layouts.map(({ id }) => id)).toEqual(
      ['T-HEADING', 'T-SECTION', 'T-UNUSED'].map(layoutStepId),
    );
    expect(layouts.at(-1)!.settings).toEqual({ sectionType: 'T-UNUSED', unused: true });
    expect(await sectionTypesInUse(model)).toEqual(['T-HEADING', 'T-SECTION']);
  });

  it('gives a section type with no layout in the format a layout step with none', async () => {
    const model = await modelOf({
      compile: (settings) => void settings.formats[0]!.sectionLayouts.pop(),
    });
    expect(await settingsOf(model, layoutStepId('T-SECTION'))).toEqual({
      sectionType: 'T-SECTION',
    });
  });

  it('gives no layout step when no section has a type', async () => {
    const model = await modelOf({
      scrivx: (scrivx) =>
        void (scrivx.sectionTypes = {
          definitions: [],
          levels: { folders: [], containers: [], files: [] },
        }),
    });
    expect((await scrivenerSteps(model)).map(({ type }) => type)).not.toContain('layout');
  });

  it("holds the project's compile settings and the format's", async () => {
    const model = await modelOf({
      compile: (settings) => {
        settings.projectSettings.replacements = [{ replace: 'a', with: 'b' }];
      },
    });
    expect(await settingsOf(model, 'contents')).toMatchObject({ scope: 'Included' });
    expect(await settingsOf(model, 'options')).toEqual(model.settings.text);
    expect(await settingsOf(model, 'project-replacements')).toEqual({
      rows: [{ replace: 'a', with: 'b' }],
    });
    expect(await settingsOf(model, 'metadata')).toMatchObject({ projectTitle: 'Fixture' });
    expect(await settingsOf(model, 'write')).toMatchObject({ targetFileField: TARGET_FILE_FIELD });
  });

  it('says whether the compile writes a metadata block, a metadata document included', async () => {
    const model = await modelOf();
    const withPlace = {
      ...model,
      settings: { ...model.settings, metadata: [] },
      format: { ...model.format, metadata: [undefined] },
    };
    const titled = { ...model, format: { ...model.format, metadata: [{ key: 'T', value: [] }] } };
    expect(await settingsOf(withPlace, 'metadata')).toMatchObject({ block: false });
    expect(await settingsOf(titled, 'metadata')).toMatchObject({ block: true });
  });

  it("holds the contents filter, the format's front matter and its styles' meanings", async () => {
    const model = await modelOf({
      compile: (settings) => {
        settings.projectSettings.content!.filter = {
          state: 'On',
          exclude: true,
          type: 'Label',
          label: '1',
        };
        settings.formats[0]!.frontAndBackMatter = {
          defaultFront: { add: true, folderId: 'PART' },
          defaultBack: { add: true, folderId: 'BACK' },
        };
      },
      topLevel: [{ id: 'BACK', type: 'Folder', title: 'Back' }],
      format: (format) => void (format.mmd!.blockQuoteStyleId = format.styles![0]!.id),
    });
    expect(await settingsOf(model, 'contents')).toMatchObject({
      filter: { field: 'label', value: '1' },
      frontMatter: 'PART',
      backMatter: 'BACK',
    });
    expect(await settingsOf(model, 'styles')).toMatchObject({
      blockQuoteStyle: model.format.blockQuoteStyle,
    });
  });

  it('writes one file for a project with no TargetFile field', async () => {
    const model = await modelOf({ scrivx: (scrivx) => void (scrivx.customFields = []) });
    expect(await settingsOf(model, 'write')).not.toHaveProperty('targetFileField');
  });
});

describe('the section types in use', () => {
  it('leaves out a first document called Metadata, and items outside the compile', async () => {
    const items = [{ id: 'META', title: 'Metadata', text: 'Key: value' }, ...ITEMS];
    expect(await sectionTypesInUse(await modelOf({ items }))).toEqual(['T-HEADING', 'T-SECTION']);
    const meta = [{ id: 'META', title: 'Metadata', text: 'Key: value' }];
    expect(await sectionTypesInUse(await modelOf({ items: meta }))).toEqual([]);
  });
});
