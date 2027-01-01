import { describe, expect, it } from 'vite-plus/test';
import { fixtureProject } from '../../test/fixture.ts';
import type { CompileWarning } from './compile-contents.ts';
import { compileModel } from './compile.ts';
import { listFormats } from './compile-format.ts';
import { findFormat } from './compiled-format.ts';
import { turnOffSetting } from './format-edit.ts';
import { compileStopFeature, compileStops, skipsPostProcessing } from './format-stops.ts';
import type { Scrformat } from './scrformat.ts';
import { readModel } from '../project/model.ts';
import { settingLabel } from './register/setting-stop.ts';

/** The fixture's format with every setting the library does not do on, as its file reads. */
async function stopped() {
  const project = await fixtureProject({
    items: [{ id: 'A', title: 'A', text: 'one' }],
    format: (model: Scrformat) => {
      model.postProcessing = { enabled: true, type: 'Script', script: 'pandoc' };
      model.transformations!.plainTextConversion = { state: 'On', conversion: 'Spacing+Indents' };
      model.transformations!.outlineIndent!.state = 'On';
    },
  });
  return {
    project,
    found: (await listFormats(project)).find(({ name }) => name === 'Fixture Format')!,
  };
}

describe('the settings of a format that stop the compile', () => {
  it('are a plain text conversion but paragraph spacing, and outline indent', async () => {
    const { found } = await stopped();
    expect(compileStops(found.model)).toEqual(['plainTextConversion', 'outlineIndent']);
    found.model.transformations!.plainTextConversion!.conversion = 'Para';
    expect(compileStops(found.model)).toEqual(['outlineIndent']);
  });

  it('are none in a format with them all off, or never set', async () => {
    const { found } = await stopped();
    found.model.transformations!.plainTextConversion!.state = 'Off';
    found.model.transformations!.outlineIndent!.state = 'Off';
    expect(compileStops(found.model)).toEqual([]);
    expect(compileStops({ ...found.model, transformations: {} })).toEqual([]);
    expect(compileStops({ ...found.model, transformations: undefined })).toEqual([]);
  });

  it.each([
    ['Spacing+Indents', 'transformations/spacing-and-indents'],
    ['All', 'transformations/all-whitespace'],
    ['Script', 'transformations/all-whitespace'],
    ['All+Margin', 'transformations/all-whitespace-margin'],
    ['Script+Margin', 'transformations/all-whitespace-margin'],
  ] as const)('name the entry of the register for the conversion %s', async (value, setting) => {
    const { found } = await stopped();
    found.model.transformations!.plainTextConversion!.conversion = value;
    expect(compileStopFeature(found.model, 'plainTextConversion')).toBe(
      `${settingLabel(setting)}: transformation PlainTextConversion ${value}`,
    );
  });

  it('name a conversion with no entry of the register by its value alone', async () => {
    const { found } = await stopped();
    found.model.transformations!.plainTextConversion!.conversion = 'Mystery';
    expect(compileStopFeature(found.model, 'plainTextConversion')).toBe(
      'transformation PlainTextConversion Mystery',
    );
  });

  it('are turned off one at a time, each keeping what it was set to, till the format compiles', async () => {
    const { project, found } = await stopped();
    await expect(() => findFormat(project, 'Fixture Format')).rejects.toThrow(
      `Unsupported: ${settingLabel('transformations/spacing-and-indents')}: transformation PlainTextConversion`,
    );
    turnOffSetting(found, 'plainTextConversion');
    expect(found.model.transformations!.plainTextConversion).toEqual({
      state: 'Off',
      conversion: 'Spacing+Indents',
    });
    turnOffSetting(found, 'outlineIndent');
    expect(found.model.transformations!.outlineIndent!.state).toBe('Off');
    expect(compileStops(found.model)).toEqual([]);
    turnOffSetting(found, 'outlineIndent');
    expect(found.model.transformations!.outlineIndent!.state).toBe('Off');
  });
});

/** The fixture's format with post-processing set, and on or off, as its file reads. */
async function postProcessed(enabled: boolean) {
  return await fixtureProject({
    items: [{ id: 'A', title: 'A', text: 'one' }],
    format: (model: Scrformat) => {
      model.postProcessing = { enabled, type: 'Script', script: 'pandoc' };
    },
  });
}

/** What a read of the fixture's format for a compile warns of. */
async function warningsOf(enabled: boolean) {
  const warnings: CompileWarning[] = [];
  const model = await readModel(await postProcessed(enabled), 'Fixture Format', (warning) =>
    warnings.push(warning),
  );
  return { model, warnings };
}

describe("a format's post-processing", () => {
  it('is skipped: the compile warns that it skips it, and writes the text', async () => {
    const { model, warnings } = await warningsOf(true);
    expect(warnings).toEqual([
      {
        message:
          '“Post-process on command-line” (Processing): The compile skips the post-processing, and writes the text as it is before the tool. It is in the compile format "Fixture Format".',
        setting: { id: 'processing/run', name: 'Post-process on command-line', pane: 'Processing' },
      },
    ]);
    expect(await compileModel(model)).toContain('one');
  });

  it('gives no warning while it is off', async () => {
    expect((await warningsOf(false)).warnings).toEqual([]);
  });

  it('is turned off, keeping what it was set to', async () => {
    const { found } = await stopped();
    expect(skipsPostProcessing(found.model)).toBe(true);
    expect(compileStops(found.model)).not.toContain('postProcessing');
    turnOffSetting(found, 'postProcessing');
    expect(found.model.postProcessing).toEqual({
      enabled: false,
      type: 'Script',
      script: 'pandoc',
    });
    expect(skipsPostProcessing(found.model)).toBe(false);
    turnOffSetting(found, 'postProcessing');
    expect(found.model.postProcessing!.enabled).toBe(false);
    expect(skipsPostProcessing({ ...found.model, postProcessing: undefined })).toBe(false);
  });

  it('stop a read of the model, and not one that asks for what the format holds', async () => {
    const { project, found } = await stopped();
    const asked = { format: found.file };
    await expect(readModel(project, asked)).rejects.toThrow('Unsupported: ');
    const { format } = await readModel(project, { ...asked, isStopRead: true });
    expect(format.name).toBe('Fixture Format');
  });
});
