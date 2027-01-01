import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { writesBarsAsTyped } from './cell-bars.ts';

const written = async (options: Partial<FixtureOptions> = {}) =>
  writesBarsAsTyped(await fixtureProject({ items: [], ...options }));

/** Compile settings that convert rich text, and escape its marks or not. */
const converts =
  (escapes: boolean): FixtureOptions['compile'] =>
  (settings) =>
    void (settings.projectSettings.options.convertRichTextToMmd = {
      convert: true,
      ...(escapes ? {} : { doNotEscape: true }),
    });

describe("a bar in a table's cell", () => {
  it('goes to the file as typed, but where the compile converts rich text and escapes marks', async () => {
    expect(await written()).toBe(true);
    expect(await written({ compile: converts(false) })).toBe(true);
    expect(await written({ compile: converts(true) })).toBe(false);
  });

  it('is left alone with no compile settings', async () => {
    expect(await written({ neverCompiled: true })).toBe(false);
  });
});
