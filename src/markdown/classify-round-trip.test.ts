import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { field, fixtureFiles, STYLES } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { MEMORY_FOLDER } from '../../test/fixture-folder.ts';
import { layouts, titled } from '../../test/compile-project.ts';
import { PARA } from '../../test/rtf-builder.ts';
import { compileFiles } from '../compile/compile-files.ts';
import { textBytes } from '../project/files.ts';
import { readModel } from '../project/model.ts';
import { openInMemory } from '../project/project.ts';
import { classifyFolder } from './classify-folder.ts';
import { styleRoles } from './style-mapping.ts';

/** The folder that the compile's files go to, in the project's files in memory. */
const ROOT = path.join(MEMORY_FOLDER, 'compiled');

/** A paragraph of a style, by the style's number in the item's `styles`. */
const styled = (index: number, text: string) => `<$Scr_Ps::${index}>${text}<!$Scr_Ps::${index}>`;

/**
 * Compiles a project to one file for each TargetFile, puts the files in a folder, and classifies
 * the folder with the same model.
 */
async function roundTrip(options: Partial<FixtureOptions>) {
  const { dir, files } = fixtureFiles({ items: [], ...options });
  const model = await readModel(await openInMemory(dir, files));
  const compiled = (await compileFiles(model, 'targetfile')).files;
  for (const { name, text } of compiled) {
    await files.writeAll([[path.join(ROOT, name), textBytes(text)]]);
  }
  const texts = new Map(compiled.map(({ name, text }) => [name, text]));
  return { result: await classifyFolder(model, ROOT, styleRoles(model.project)), texts };
}

describe('classifyFolder: a compile read back', () => {
  it('gives each compiled file the section type and the styles of its item', async () => {
    const { result, texts } = await roundTrip({
      items: [
        {
          id: 'A',
          title: 'Setup',
          section: 'T-HEADING',
          custom: { targetfile: 'setup.md' },
          text: 'Intro.',
        },
        {
          id: 'B',
          title: 'Notes',
          section: 'T-SECTION',
          custom: { targetfile: 'notes.md' },
          text: [styled(0, 'marked'), styled(1, 'quoted'), 'Plain.'].join(PARA + PARA),
          styles: [STYLES.marked, STYLES.blockQuote],
        },
      ],
      compile: (settings) => {
        settings.projectSettings.replacements = [{ replace: '| ', with: '¦ ' }];
      },
    });
    expect(texts).toEqual(
      new Map([
        ['setup.md', '[Setup]\nIntro.'],
        ['notes.md', '::: {file="notes.md"}\n\n¦ marked\n\n> quoted\n\nPlain.\n\n:::'],
      ]),
    );
    const read = result.files.map(({ file, sections, constructs }) => [
      file,
      sections.map(({ sectionType }) => sectionType),
      constructs.map(({ kind, style }) => [kind, style]),
    ]);
    expect(read).toEqual([
      [
        'notes.md',
        [{ by: 'format', sectionType: 'T-SECTION', layout: 'L-TEXT' }],
        [
          ['paragraph', { by: 'markdown' }],
          ['paragraph', { by: 'format', style: 'Marked' }],
          ['paragraph', { by: 'format', style: 'Block Quote' }],
          ['paragraph', { by: 'markdown' }],
          ['paragraph', { by: 'markdown' }],
        ],
      ],
      [
        'setup.md',
        [{ by: 'format', sectionType: 'T-HEADING', layout: 'L-HEADING' }],
        [['paragraph', { by: 'markdown' }]],
      ],
    ]);
  });

  it("reads the fixed texts around a compiled title as its layout's marks", async () => {
    const { result, texts } = await roundTrip({
      items: [
        {
          id: 'A',
          title: 'Wait',
          section: 'T-SECTION',
          custom: { targetfile: 'wait.md' },
          text: 'Body.',
        },
      ],
      format: (format) => {
        titled(false)(format);
        const { heading, textSection } = layouts(format);
        heading.include = { text: true };
        textSection.prefix = undefined;
        textSection.suffix = undefined;
        textSection.titles = { prefix: { text: 'Part ' }, suffix: { text: '!' } };
      },
    });
    expect(texts).toEqual(new Map([['wait.md', '# Part Wait!\n\nBody.']]));
    expect(
      result.files.map(({ sections }) => sections.map(({ sectionType }) => sectionType)),
    ).toEqual([[{ by: 'format', sectionType: 'T-SECTION', layout: 'L-TEXT' }]]);
  });

  it('reads the title that <$title> placeholders write, wherever the layout writes them', async () => {
    const { result, texts } = await roundTrip({
      items: [
        {
          id: 'A',
          title: 'Setup',
          section: 'T-HEADING',
          custom: { targetfile: 'setup.md' },
          text: 'Intro.',
        },
      ],
      format: (format) => {
        const { heading } = layouts(format);
        heading.prefix = { document: field('[<$title>] <$title>\\\n') };
        heading.titles = { prefix: { text: '<$title>: ' } };
      },
    });
    expect(texts).toEqual(new Map([['setup.md', '[Setup] Setup\n# Setup: \n\nIntro.']]));
    expect(result.files[0]!.sections.map(({ title }) => title)).toEqual(['Setup']);
  });
});
