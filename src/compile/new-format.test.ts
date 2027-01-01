import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { findFormatFile, listFormats } from './compile-format.ts';
import { compileModel } from './compile.ts';
import { showFormat } from './format-changes.ts';
import { changeLayout } from './layout-changes.ts';
import { readFormatDesign } from './format-design.ts';
import { newFormat } from './format-manage.ts';
import { readModel } from '../project/model.ts';
import { readTextAsync } from '../project/files.ts';
import { openInMemory } from '../project/project.ts';
import { saveProject } from '../project/save.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { opened } from '../../test/format-design-project.ts';

/** The stock eight layouts, in the order Scrivener lists them. */
const STOCK_LAYOUTS = [
  'Chapter Number',
  'Chapter Number and Text',
  'New Page Heading',
  'New Page Heading and Text',
  'Heading',
  'Text Section with Heading',
  'Text Section',
  'New Page',
];

/** The fixed IDs that Scrivener gives the eight, in the same order. */
const STOCK_IDS = [
  'CHAPTER-NUMBER',
  'CHAPTER-NUMBER-AND-TEXT',
  'NEW-PAGE-HEADER',
  'NEW-PAGE-HEADER-WITH-TEXT',
  'HEADER',
  'TEXT-WITH-HEADER',
  'TEXT-SECTION',
  'NEW-PAGE',
];

describe('a new format', () => {
  it('starts with the stock eight layouts, under the name given and an ID of its own', async () => {
    const { project } = await opened();
    const made = await newFormat(project, 'Fresh');
    expect(made).toMatchObject({ name: 'Fresh' });
    expect(made.file).toBe(
      path.join(project.dir, 'Settings', 'Compile Formats', 'Fresh.scrformat'),
    );
    expect(made.id).toMatch(/^[0-9A-F-]{36}$/);
    // Each new format has the fixed IDs of the eight, as Scrivener gives them.
    expect(made.model.sectionLayouts.map(({ id }) => id)).toEqual(STOCK_IDS);
    expect((await newFormat(project, 'Another')).id).not.toBe(made.id);
    const design = readFormatDesign(made);
    expect(design.name).toBe('Fresh');
    expect(design.layouts.map(({ name }) => name)).toEqual(STOCK_LAYOUTS);
  });

  it('is written beside the others, used next, with no section type given a layout', async () => {
    const { dir, files, project } = await opened();
    const before = project.compileSettings!.formats.length;
    await saveProject(project, { formats: [await newFormat(project, 'Fresh')] });
    const again = await openInMemory(dir, files);
    expect((await listFormats(again)).map(({ name }) => name)).toContain('Fresh');
    expect(again.compileSettings!.formats).toHaveLength(before);
    const shown = await showFormat(again);
    expect(shown.design.name).toBe('Fresh');
    expect(shown.design.layouts.map(({ name }) => name)).toEqual(STOCK_LAYOUTS);
    expect(Object.values(shown.sectionTypes).every((layout) => layout === undefined)).toBe(true);
    expect(await compileModel(await readModel(again))).toContain('one');
  });

  it('is written as its source, and reads back with nothing unread', async () => {
    const { project } = await opened();
    const made = await newFormat(project, 'Fresh');
    await saveProject(project, { formats: [made] });
    const written = await readTextAsync(project.files.promises, made.file);
    expect(written).toContain(`<CompileFormat Name="Fresh" ID="${made.id}">`);
    expect(written).toBe(made.source);
    expect(made.unsupported).toEqual(newUnread());
  });

  it('holds no CSS for scripts, which only a script in an ebook reads', async () => {
    const { project } = await opened();
    const { model } = await newFormat(project, 'Fresh');
    expect(model.ebook!.scriptSettings).toEqual({ hasScriptFormatting: false, css: '' });
  });

  it('reads a layout with no Include as holding nothing, and one with no UseDefault as its own separators', async () => {
    const { project } = await opened();
    const { layouts } = readFormatDesign(await newFormat(project, 'Fresh'));
    const [number, numberAndText] = layouts;
    expect(number).toMatchObject({ titles: false, text: false, ownSeparators: false });
    expect(numberAndText).toMatchObject({ titles: false, text: true, ownSeparators: true });
    expect(layouts.at(-1)).toMatchObject({ name: 'New Page', ownSeparators: true });
  });

  it('gives a layout with no Include one only once it includes something', async () => {
    const { project } = await opened();
    await saveProject(project, { formats: [await newFormat(project, 'Fresh')] });
    const include = async () => (await findFormatFile(project)).model.sectionLayouts[0]!.include;
    await saveProject(
      project,
      await changeLayout(project, 'Chapter Number', { prefixAfterTitle: true }),
    );
    expect(await include()).toBeUndefined();
    await saveProject(project, await changeLayout(project, 'Chapter Number', { titles: true }));
    expect(await include()).toEqual({ titles: true });
  });

  it('cannot take the name or the file of another format', async () => {
    const { project } = await opened();
    await expect(() => newFormat(project, 'Fixture Format')).rejects.toThrow(
      'The project already has a format "Fixture Format".',
    );
    await expect(() => newFormat(project, 'Fixture/Format')).rejects.toThrow(
      'The project already has a format "Fixture/Format".',
    );
  });

  it('needs no compile settings', async () => {
    const { project } = await opened();
    project.compileSettings = undefined;
    expect((await newFormat(project, 'Fresh')).name).toBe('Fresh');
  });
});
