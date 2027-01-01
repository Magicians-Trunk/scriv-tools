import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { listFormats, PROJECT_FORMATS } from './compile-format.ts';
import { readFormatChoices } from './format-choices.ts';
import { fixFormatIds, sharingIds } from './format-ids.ts';

/**
 * A project in memory whose format, Fixture Format, has a copy of its file beside it, made by
 * hand, under the same ID. Its compile settings give the format's ID its layouts.
 */
async function copied(options: Parameters<typeof fixtureFiles>[0] = { items: [] }) {
  const { dir, files } = fixtureFiles(options);
  const folder = path.join(dir, ...PROJECT_FORMATS);
  await files.writeAll([
    [
      path.join(folder, 'Fixture-Format copy.scrformat'),
      await files.promises.readFile(path.join(folder, 'Fixture-Format.scrformat')),
    ],
  ]);
  return { dir, files, project: await openInMemory(dir, files) };
}

describe('sharingIds', () => {
  it('gives each format that shares its ID with another, in order, and no other', async () => {
    const { project } = await copied();
    const [one, two] = await listFormats(project);
    const other = { ...one!, id: 'OTHER' };
    expect(sharingIds([other, one!, two!])).toEqual([one, two]);
    expect(sharingIds([other, one!])).toEqual([]);
  });
});

describe('fixFormatIds', () => {
  it('gives every format of a shared ID a new one of its own, which the save writes', async () => {
    const { dir, files, project } = await copied();
    const [before] = await listFormats(project);
    const { formats } = await fixFormatIds(project);
    expect(formats.map(({ name }) => name)).toEqual(['Fixture Format', 'Fixture Format']);
    const ids = formats.map(({ id }) => id);
    expect(new Set([...ids, before!.id]).size).toBe(3);
    expect(formats.map(({ model }) => model.id)).toEqual(ids);
    await saveProject(project, { formats });
    const saved = await listFormats(await openInMemory(dir, files));
    expect(saved.map(({ id }) => id)).toEqual(ids);
    expect(sharingIds(saved)).toEqual([]);
  });

  it("removes the old ID's choices, so the formats lose their layouts, and says so", async () => {
    const { dir, files, project } = await copied();
    const [before] = await listFormats(project);
    const { formats, warnings } = await fixFormatIds(project);
    expect(warnings[0]).toBe(
      'The section types no longer have the layouts the project gave "Fixture Format", "Fixture Format", as each has a new ID. Give them again with scriv-tools format assign.',
    );
    await saveProject(project, { formats });
    const reopened = await openInMemory(dir, files);
    expect(reopened.compileSettings!.formats.map(({ id }) => id)).not.toContain(before!.id);
    for (const format of [before!, ...formats]) {
      expect(readFormatChoices(reopened, format).layouts).toEqual({});
    }
  });

  it('points the last-used format at the first of its formats in the list, and says so', async () => {
    const { dir, files, project } = await copied({
      items: [],
      compile: (settings) => {
        settings.lastUsedFormats.pdf = settings.lastUsedFormats.mmd!;
      },
    });
    const { formats, warnings } = await fixFormatIds(project);
    const [first] = formats;
    expect(warnings[1]).toBe(
      'The project\'s last-used format is now "Fixture Format", under its new ID.',
    );
    await saveProject(project, { formats });
    const { lastUsedFormats } = (await openInMemory(dir, files)).compileSettings!;
    expect(lastUsedFormats).toMatchObject({ mmd: first!.id, pdf: first!.id });
    expect(first!.file).toBe((await listFormats(await openInMemory(dir, files)))[0]!.file);
  });

  it('says nothing of layouts or the last-used format when the shared ID had neither', async () => {
    const { project } = await copied({
      items: [],
      compile: (settings) => {
        settings.formats = [];
        settings.lastUsedFormats = {};
      },
    });
    const { formats, warnings } = await fixFormatIds(project);
    expect(formats).toHaveLength(2);
    expect(warnings).toEqual([]);
  });

  it('changes only the formats of a project that has no compile settings', async () => {
    const { project } = await copied({ items: [], neverCompiled: true });
    const { formats, warnings } = await fixFormatIds(project);
    expect(formats).toHaveLength(2);
    expect(warnings).toEqual([]);
    expect(project.compileSettings).toBeUndefined();
  });

  it('changes nothing when no two formats share an ID', async () => {
    const { dir, files } = fixtureFiles({ items: [] });
    expect(await fixFormatIds(await openInMemory(dir, files))).toEqual({
      formats: [],
      warnings: [],
    });
  });
});
