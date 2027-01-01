import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { copyItems } from './copy-items.ts';
import { projectName } from './project.ts';
import { setCompileChoices } from '../compile/compile-choices.ts';
import type { CompileFilter } from '../compile/compile-settings.ts';
import type { Scrivx } from './scrivx.ts';
import { filterIn, lastUsedSettings, settingsDiffering } from './section-settings.ts';

/** A fixture project with one page in its Draft. */
const project = (options: Omit<FixtureOptions, 'items'> = {}) =>
  fixtureProject({ items: [{ id: 'PAGE', title: 'Page', text: 'Words.' }], ...options });

/** The settings of a project whose format writes a style of that name as a code span. */
const codeSpanIn = async (name: string) =>
  lastUsedSettings(
    await project({
      format: (format) => {
        format.styles!.push({ name, id: 'F-ONE', type: 'Para', prefix: '> ' });
        format.mmd!.codeSpanId = 'F-ONE';
      },
    }),
  );

describe('lastUsedSettings', () => {
  it("reads the compile panel's choices and the last used format's own settings, each style by its name", async () => {
    const settings = (await lastUsedSettings(
      await project({
        compile: (compile) => void (compile.projectSettings.options.convertLinksToMmd = true),
        format: (format) => {
          format.styles!.push({ name: 'Note', id: 'F-NOTE', type: 'Para', prefix: '> ' });
          format.mmd!.codeSpanId = 'F-NOTE';
        },
      }),
    ))!;
    expect(settings.panel).toMatchObject({ convertLinks: true });
    expect(settings.panel).not.toHaveProperty('projectTitle');
    expect(settings.format).toMatchObject({ codeSpanStyle: 'Note' });
    expect(settings.format).not.toHaveProperty('layouts');
  });

  it('has none for a project never compiled', async () => {
    expect(await lastUsedSettings(await project({ neverCompiled: true }))).toBeUndefined();
  });

  it('has none for a project that does not hold its last used format', async () => {
    const gone = await project({
      compile: (compile) => void (compile.lastUsedFormats = { mmd: 'GONE' }),
    });
    expect(await lastUsedSettings(gone)).toBeUndefined();
  });

  it('goes with items copied out, for the project that takes them in to compare', async () => {
    const from = await project({ format: (format) => void (format.mmd!.usePandocSyntax = true) });
    expect(await copyItems(from, ['PAGE'])).toMatchObject({
      from: projectName(from),
      settings: await lastUsedSettings(from),
    });
    expect(await copyItems(await project({ neverCompiled: true }), ['PAGE'])).not.toHaveProperty(
      'settings',
    );
  });
});

describe('settingsDiffering', () => {
  it('compares nothing when a side has no settings', async () => {
    const settings = await lastUsedSettings(await project());
    expect(settingsDiffering(settings, undefined, [])).toEqual([]);
    expect(settingsDiffering(undefined, settings, [])).toEqual([]);
  });

  it('leaves out a style setting whose meaning the copy already tells of', async () => {
    const [source, target] = [await codeSpanIn('Note'), await codeSpanIn('Aside')];
    expect(settingsDiffering(source, target, []).map(({ key }) => key)).toEqual(['codeSpanStyle']);
    const lost = [{ style: 'Note', meaning: 'code span' }];
    expect(settingsDiffering(source, target, lost)).toEqual([]);
  });
});

/**
 * A project whose lists give the label Draft Two, the status Checked and the collection Picked the
 * IDs `id`, and whose compile filters as `filter` asks.
 */
async function listed(
  id: string,
  filter: (id: string) => CompileFilter,
  names = ['Draft Two', 'Checked', 'Picked'],
) {
  const [label, status, collection] = names;
  const made = await project({
    scrivx: (scrivx: Scrivx) => {
      scrivx.labelSettings.labels.push({ id, name: label! });
      scrivx.statusSettings.statuses.push({ id, name: status! });
      scrivx.collections.push({
        type: 'Arbitrary',
        id,
        color: [0, 0, 0],
        title: collection!,
        binderIds: [],
      });
    },
  });
  await setCompileChoices(made, { filter: filter(id) });
  return made;
}

/** A filter that keeps only the items with the label of that ID. */
const onlyLabel = (id: string): CompileFilter => ({ field: 'label', value: id, keep: true });

describe('a compile filter in two projects', () => {
  it('agrees where the two projects give its label, status or collection other IDs', async () => {
    for (const field of ['label', 'status', 'collection'] as const) {
      const filter = (id: string): CompileFilter => ({ field, value: id });
      const differs = settingsDiffering(
        await lastUsedSettings(await listed('7', filter)),
        await lastUsedSettings(await listed('8', filter)),
        [],
      );
      expect(differs.map(({ key }) => key)).not.toContain('filter');
    }
  });

  it('differs, by name, where one ID names other entries', async () => {
    const [filtered] = settingsDiffering(
      await lastUsedSettings(await listed('7', onlyLabel)),
      await lastUsedSettings(await listed('7', onlyLabel, ['Final', 'Checked', 'Picked'])),
      [],
    );
    expect(filtered).toMatchObject({
      key: 'filter',
      source: { field: 'label', keep: true, name: 'Draft Two' },
      target: { field: 'label', keep: true, name: 'Final' },
    });
  });

  it('keeps a filter on a custom field, or on an ID its list lacks, as it is', async () => {
    const custom: CompileFilter = { field: 'custom', fieldId: 'owner', value: 'Ada' };
    expect((await lastUsedSettings(await listed('7', () => custom)))!.panel.filter).toEqual(custom);
    const gone: CompileFilter = { field: 'status', value: 'GONE' };
    expect((await lastUsedSettings(await listed('7', () => gone)))!.panel.filter).toEqual(gone);
  });

  it("becomes this project's own filter by the name of its entry", async () => {
    const into = await listed('8', (id) => ({ field: 'label', value: id }));
    expect(filterIn(into, { field: 'label', name: 'Draft Two', keep: true })).toEqual({
      field: 'label',
      value: '8',
      keep: true,
    });
    expect(filterIn(into, { field: 'collection', name: 'Picked' })).toEqual({
      field: 'collection',
      value: '8',
    });
    expect(filterIn(into, { field: 'status', name: 'Nowhere' })).toBeUndefined();
    expect(filterIn(into, undefined)).toBeUndefined();
    const custom: CompileFilter = { field: 'custom', fieldId: 'owner', value: 'Ada' };
    expect(filterIn(into, custom)).toBe(custom);
  });
});
