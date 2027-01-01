import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { fixtureFiles } from '../../test/fixture.ts';
import { readCompileChoices, setCompileChoices } from './compile-choices.ts';
import type { CompileXml } from './compile-xml.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { readModel } from '../project/model.ts';
import { compileModel } from './compile.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { items, compiled } from '../../test/compile-choices-project.ts';
import { readTextAsync } from '../project/files.ts';

/** The sections a template's compile settings may leave out, as APA's starter does. */
const LEFT_OUT = ['<Content', '<MetaData', '<ResampleImages', '<PDF', '<Scriptwriting', '<Ebook'];

/** One document's compiled text, in the fixture format's file. */
const wrapped = (text: string) => `::: {file=""}\n\n${text}\n\n:::`;

/** A project whose compile settings leave out what `leave` names. */
async function leaving(leave: { metadata?: boolean } = {}) {
  const { dir, files } = fixtureFiles({
    items,
    compile: ({ projectSettings: settings }: CompileXml) => {
      const held: Partial<typeof settings> = settings;
      const options: Partial<typeof settings.options> = settings.options;
      delete held.content;
      if (leave.metadata) {
        delete held.metadata;
      }
      delete options.resampleImages;
      delete options.pdf;
      delete options.scriptwriting;
      delete options.ebook;
    },
  });
  return {
    file: path.join(dir, 'Settings', 'compile.xml'),
    files,
    project: await openInMemory(dir, files),
  };
}

describe('compile settings that leave out a section', () => {
  it('reads them whole, and writes back none of what they left out', async () => {
    const { file, files, project } = await leaving({ metadata: true });
    const held = await readTextAsync(files.promises, file);
    for (const name of LEFT_OUT) {
      expect(held).not.toContain(name);
    }
    expect(project.unsupported.compileSettings).toEqual(newUnread());
    await setCompileChoices(project, { removeComments: false });
    await saveProject(project);
    expect(await readTextAsync(files.promises, file)).toBe(
      held.replace('<RemoveComments>Yes<', '<RemoveComments>No<'),
    );
  });

  it("reads PDF compression without a quality, as the LaTeX starter's, and writes none back", async () => {
    const { dir, files } = fixtureFiles({
      items,
      compile: ({ projectSettings: { options } }: CompileXml) => {
        const compression: Partial<NonNullable<typeof options.pdf>['compression']> =
          options.pdf!.compression;
        delete compression.compressionQuality;
      },
    });
    const file = path.join(dir, 'Settings', 'compile.xml');
    const held = await readTextAsync(files.promises, file);
    expect(held).toContain('<Compression');
    expect(held).not.toContain('<CompressionQuality');
    const project = await openInMemory(dir, files);
    expect(project.unsupported.compileSettings).toEqual(newUnread());
    await setCompileChoices(project, { removeComments: false });
    await saveProject(project);
    expect(await readTextAsync(files.promises, file)).toBe(
      held.replace('<RemoveComments>Yes<', '<RemoveComments>No<'),
    );
  });

  it("compiles without contents settings as Scrivener's defaults: included items, no group text, no filter", async () => {
    const { project } = await leaving();
    const choices = readCompileChoices(project);
    expect([choices.scope, choices.includeGroupText, choices.filter]).toEqual([
      'Included',
      false,
      undefined,
    ]);
    expect(await compiled(project)).toContain('one words');
  });

  it("compiles without metadata as Scrivener's automatic fields: the file name, Author Information, no block", async () => {
    const { dir, files } = fixtureFiles({
      items: [
        { id: 'A', title: 'First', text: '<$projecttitle> (<$abbr_projecttitle>) by <$author>' },
      ],
      compile: ({ projectSettings }: CompileXml) => {
        delete (projectSettings as Partial<typeof projectSettings>).metadata;
      },
    });
    const model = await readModel(await openInMemory(dir, files));
    expect(await compileModel(model, { author: 'Ada' })).toBe(wrapped('Fixture (Fixture) by Ada'));
    expect(await compileModel(model)).toBe(wrapped('Fixture (Fixture) by '));
  });

  it("starts left-out contents from a new project's when a contents choice is first set", async () => {
    const { file, files, project } = await leaving();
    await setCompileChoices(project, { scope: 'All' });
    await saveProject(project);
    const written = await readTextAsync(files.promises, file);
    expect(written).toContain(
      [
        '<ProjectSettings>',
        '        <Content Scope="All">',
        '            <Filter State="Off" Exclude="No" Type="Label">',
        '                <Label>-1</Label>',
        '                <Status>-1</Status>',
        '            </Filter>',
        '        </Content>',
      ].join('\n'),
    );
    const reopened = readCompileChoices(
      await openInMemory(path.dirname(path.dirname(file)), files),
    );
    expect([reopened.scope, reopened.includeGroupText, reopened.filter]).toEqual([
      'All',
      false,
      undefined,
    ]);
  });

  it('refuses a change to left-out metadata, and changes nothing', async () => {
    const { project } = await leaving({ metadata: true });
    await expect(() => setCompileChoices(project, { author: 'Ada' })).rejects.toThrow(
      "Unsupported: a change to compile settings with no MetaData element in ProjectSettings. Change the setting once in Scrivener's compile panel, which adds the element",
    );
    await setCompileChoices(project, { convertLinks: false, metadata: undefined });
    expect(project.compileSettings!.projectSettings.options.convertLinksToMmd).toBe(false);
    await expect(() => setCompileChoices(project, { author: 'Ada', scope: 'All' })).rejects.toThrow(
      'no MetaData element',
    );
    expect(project.compileSettings!.projectSettings.content).toBeUndefined();
  });
});
