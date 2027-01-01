import { describe, expect, it } from 'vite-plus/test';
import { writeFormat } from './compile-format.ts';
import type { FoundFormat } from './compile-format.ts';
import { readFormatDesign } from './format-design.ts';
import { setFormatDesign } from './format-edit.ts';
import { compileOn } from '../../test/setting-trial.ts';
import { formatOf, opened } from '../../test/format-design-project.ts';

/** The names and the values that a format's file holds for Statistics, in order. */
function heldIn(found: FoundFormat): string[] {
  const [, held = ''] = /<Statistics>(.*?)<\/Statistics>/su.exec(writeFormat(found)) ?? [];
  return [...held.matchAll(/<(\w+)>(\w+)</gu)].map(([, name, value]) => `${name} ${value}`);
}

/** What Scrivener writes for the settings that each of its formats has on. */
const ALWAYS_ON = ['ExcludeFrontMatter Yes', 'ExcludeBackMatter Yes'];

/** The Statistics of Scrivener's own format for a manuscript in Courier, MS-Courier. */
const MS_COURIER = [...ALWAYS_ON, 'CountMainText Yes'];

/** Every setting that a person changes, on, in the order of Scrivener's formats. */
const ALL_ON = [
  ...ALWAYS_ON,
  'CountAllText Yes',
  'CountMainText Yes',
  'CountNotes Yes',
  'CountSynopses Yes',
  'SpacesExcludeWhitespace Yes',
  'IncludeFootnotes Yes',
  'IncludeAnnotations Yes',
];

describe("a format's Statistics", () => {
  it('go to the file as Scrivener writes each: Yes for one that is on, and nothing for one that is off', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    found.model.statistics = {
      excludeFrontMatter: true,
      excludeBackMatter: true,
      countMainText: true,
    };
    const on = {
      countAllText: true,
      countNotes: true,
      countFootnotes: true,
      countSynopses: true,
      countAnnotations: true,
      countWithoutSpaces: true,
    };
    await setFormatDesign(project, found, on);
    expect(heldIn(found)).toEqual(ALL_ON);
    expect(readFormatDesign(found)).toMatchObject(on);

    const off = Object.fromEntries(Object.keys(on).map((key) => [key, false]));
    await setFormatDesign(project, found, off);
    expect(heldIn(found)).toEqual(MS_COURIER);
    expect(readFormatDesign(found)).toMatchObject(off);
  });

  it('change alone, and leave the rest of the file as it was', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    await setFormatDesign(project, found, { countAllText: true });
    const before = writeFormat(found);
    await setFormatDesign(project, found, { countNotes: true });
    expect(writeFormat(found).replace(/ *<CountNotes>Yes<\/CountNotes>\n/u, '')).toBe(before);
  });

  it('stay missing in a format with none, until a change turns one on', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    delete found.model.statistics;
    expect(readFormatDesign(found)).toMatchObject({ countAllText: false, countNotes: false });
    await setFormatDesign(project, found, { countAllText: false, documentSuffix: 'End' });
    expect(found.model.statistics).toBeUndefined();
    await setFormatDesign(project, found, { countNotes: true });
    expect(heldIn(found)).toEqual(['CountNotes Yes']);
  });

  it('move no count beyond their own in a format with none, on or off again', async () => {
    const { project } = await opened();
    const found = await formatOf(project);
    delete found.model.statistics;
    const counted = async () =>
      (
        await compileOn({
          text: 'one two <$wc>',
          format: (model) => void (model.statistics = found.model.statistics),
        })
      ).text;
    const before = await counted();
    expect(before).toContain('one two 0');
    for (const key of ['countNotes', 'countFootnotes', 'countAllText'] as const) {
      delete found.model.statistics;
      await setFormatDesign(project, found, { [key]: true });
      expect(await counted()).toContain(key === 'countAllText' ? 'one two 4' : 'one two 0');
      await setFormatDesign(project, found, { [key]: false });
      expect(await counted()).toBe(before);
    }
  });
});
