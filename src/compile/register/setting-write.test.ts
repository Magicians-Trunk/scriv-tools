import { describe, expect, it } from 'vite-plus/test';
import * as path from 'node:path';
import { heldFixture } from '../../../test/held-fixture.ts';
import { listFormats, readFormatFile, writeFormat } from '../compile-format.ts';
import type { FoundFormat } from '../compile-format.ts';
import { writeCompileXml } from '../compile-xml.ts';
import { EditError } from '../../edit/edit-pieces.ts';
import { readTextAsync, textBytes } from '../../project/files.ts';
import { memoryFiles } from '../../project/memory-files.ts';
import { createProject } from '../../project/new-project.ts';
import { derivedIds } from '../../project/project-ids.ts';
import type { Project } from '../../project/project.ts';
import { scrformat, writeScrformat } from '../scrformat.ts';
import { newUnread } from '../../xml/xml-codec.ts';
import { parseXml } from '../../xml/xml.ts';
import { setCompileSetting, setFormatSetting, withSetting } from './setting-write.ts';

const NOW = new Date('2026-01-02T03:04:05Z');
const OPTIONS = 'CompileSettings/ProjectSettings/Options';
const HIGHLIGHTS = `${OPTIONS}/RemoveHighlights`;
const COMPLETE = 'CompileSettings/ProjectSettings/Content@TreatAsComplete';
const COUNT_NOTES = 'CompileFormat/Statistics/CountNotes';
const NOTES = { id: 'statistics/notes', at: COUNT_NOTES } as const;
const PADDING = 'CompileFormat/SectionLayouts/Layout/PagePadding';
const TITLE_FORMATTING = 'CompileFormat/SectionLayouts/Layout/Formatting/Title';

async function blankProject(): Promise<Project> {
  return createProject('/work', 'Settings', 'Mac', memoryFiles(), {
    now: NOW,
    ids: derivedIds('settings'),
  });
}

/** The basic project's format, changed, read from files in memory. */
async function basicFormat(change: (xml: string) => string = (xml) => xml): Promise<FoundFormat> {
  const { dir, held } = heldFixture('basic.scriv');
  const files = held();
  const file = path.join(dir, 'Settings', 'Compile Formats', 'Fixture-MultiMarkdown.scrformat');
  await files.writeAll([[file, textBytes(change(await readTextAsync(files.promises, file)))]]);
  return readFormatFile(file, files.promises);
}

async function multiMarkdown(project: Project): Promise<FoundFormat> {
  return (await listFormats(project)).find(({ model }) => model.name === 'MultiMarkdown')!;
}

const compileFile = (project: Project) =>
  writeCompileXml(project.compileSettings!, project.unsupported);

/** The text of each element of this name in the XML, in order. */
const textsOf = (xml: string, name: string) =>
  [...xml.matchAll(new RegExp(`<${name}>([^<]*)</${name}>`, 'g'))].map((match) => match[1]);

describe('setCompileSetting', () => {
  it('writes a setting that the library keeps unread, and the file keeps it', async () => {
    const project = await blankProject();
    setCompileSetting(
      project,
      { id: 'general-options/remove-highlighting', at: HIGHLIGHTS },
      'Yes',
    );
    expect(textsOf(compileFile(project), 'RemoveHighlights')).toEqual(['Yes']);
    expect([...project.unsupported.compileSettings.kept]).toContain(
      'a RemoveHighlights element in Options',
    );
  });

  it('changes the value of a setting that it wrote before', async () => {
    const project = await blankProject();
    const place = { id: 'general-options/remove-highlighting', at: HIGHLIGHTS } as const;
    setCompileSetting(project, place, 'Yes');
    setCompileSetting(project, place, 'No');
    expect(textsOf(compileFile(project), 'RemoveHighlights')).toEqual(['No']);
  });

  it('sets an attribute that the model reads, in its field', async () => {
    const project = await blankProject();
    setCompileSetting(project, { id: 'contents/complete-manuscript', at: COMPLETE }, 'No');
    expect(project.compileSettings!.projectSettings.content!.treatAsComplete).toBe(false);
    setCompileSetting(project, { id: 'contents/complete-manuscript', at: COMPLETE }, 'Yes');
    expect(project.compileSettings!.projectSettings.content!.treatAsComplete).toBe(true);
  });

  it('refuses a path that the register does not give the setting', async () => {
    const project = await blankProject();
    expect(() =>
      setCompileSetting(project, { id: 'contents/complete-manuscript', at: HIGHLIGHTS }, 'Yes'),
    ).toThrow(EditError);
  });

  it('refuses a path of a format file', async () => {
    const project = await blankProject();
    expect(() =>
      setCompileSetting(project, { id: 'statistics/notes', at: COUNT_NOTES }, 'Yes'),
    ).toThrow(
      '"Only include: Notes" is not at CompileFormat/Statistics/CountNotes in the CompileSettings file.',
    );
  });

  it('keeps refusing compile settings with an element that the library does not know', async () => {
    const project = await blankProject();
    project.unsupported.compileSettings.unknown.add('a Unheard element in CompileSettings');
    setCompileSetting(
      project,
      { id: 'general-options/remove-highlighting', at: HIGHLIGHTS },
      'Yes',
    );
    expect(() => compileFile(project)).toThrow('a Unheard element in CompileSettings');
  });

  it('refuses a project with no compile settings', async () => {
    const project = await blankProject();
    delete project.compileSettings;
    expect(() =>
      setCompileSetting(
        project,
        { id: 'general-options/remove-highlighting', at: HIGHLIGHTS },
        'Yes',
      ),
    ).toThrow('The project has no compile settings.');
  });
});

describe('setFormatSetting', () => {
  it('writes an unread setting in an element that the format did not have', async () => {
    const found = await multiMarkdown(await blankProject());
    setFormatSetting(found, { id: 'statistics/notes', at: COUNT_NOTES }, 'Yes');
    expect(textsOf(writeFormat(found), 'CountNotes')).toEqual(['Yes']);
  });

  it('keeps refusing a format that missed parts Scrivener writes', async () => {
    const found = await basicFormat((xml) => xml.replace('<Between Type="Single"/>', ''));
    setFormatSetting(found, NOTES, 'Yes');
    expect(() => writeFormat(found)).toThrow(
      'Unsupported: a write of the compile format "Fixture MultiMarkdown", which holds a missing',
    );
  });

  it('keeps refusing a format with text that the library does not know', async () => {
    const found = await basicFormat((xml) =>
      xml.replace('</CompileFormat>', 'stray words</CompileFormat>'),
    );
    setFormatSetting(found, NOTES, 'Yes');
    expect(() => writeFormat(found)).toThrow('text beside the elements of CompileFormat');
  });

  it('sets a setting in the layout that it names, and in no other', async () => {
    const found = await multiMarkdown(await blankProject());
    const [first, second] = found.model.sectionLayouts;
    setFormatSetting(
      found,
      { id: 'section-layouts/page-padding', at: PADDING, named: { Layout: second!.name } },
      '3',
    );
    const layouts = found.model.sectionLayouts;
    expect(layouts.find(({ name }) => name === second!.name)!.pagePadding).toBe(3);
    expect(layouts.find(({ name }) => name === first!.name)!.pagePadding).toBeUndefined();
  });

  it('takes a path under one that takes in all that its element holds', async () => {
    const found = await multiMarkdown(await blankProject());
    const { name } = found.model.sectionLayouts[0]!;
    setFormatSetting(
      found,
      {
        id: 'section-layouts/part-header-level',
        at: `${TITLE_FORMATTING}@HeaderLevel`,
        named: { Layout: name },
      },
      '2',
    );
    expect(writeFormat(found)).toMatch(/<Title[^>]* HeaderLevel="2"/);
  });

  it('refuses a layout that the format does not have', async () => {
    const found = await multiMarkdown(await blankProject());
    expect(() =>
      setFormatSetting(
        found,
        { id: 'section-layouts/page-padding', at: PADDING, named: { Layout: 'Nowhere' } },
        '3',
      ),
    ).toThrow('There is no Layout named "Nowhere".');
  });
});

describe('withSetting', () => {
  it('writes a setting under an empty element, or one it adds, past a comment, and keeps the comment', () => {
    const xml = '<CompileFormat Name="Small" ID="1"><!-- kept --><Statistics/></CompileFormat>';
    const model = scrformat.read(parseXml(xml, scrformat.name, scrformat.ordered)!, newUnread());
    const { model: changed } = withSetting(
      scrformat,
      model,
      { id: 'statistics/notes', at: COUNT_NOTES },
      'Yes',
    );
    const { model: friendly, unread } = withSetting(
      scrformat,
      changed,
      { id: 'plain-text/xml-friendly', at: 'CompileFormat/PlainText/XMLFriendly' },
      'Yes',
    );
    const written = writeScrformat(friendly);
    expect(written).toContain('<!-- kept -->');
    expect(written).toContain('<CountNotes>Yes</CountNotes>');
    expect(written).toContain('<XMLFriendly>Yes</XMLFriendly>');
    expect([...unread.kept]).toContain('a XMLFriendly element in PlainText');
  });

  it('leaves the model it is given as it was', () => {
    const xml = '<CompileFormat Name="Small" ID="1"><Statistics/></CompileFormat>';
    const model = scrformat.read(parseXml(xml, scrformat.name, scrformat.ordered)!, newUnread());
    const { model: first } = withSetting(scrformat, model, NOTES, 'Yes');
    withSetting(scrformat, first, NOTES, 'No');
    expect(textsOf(writeScrformat(first), 'CountNotes')).toEqual(['Yes']);
  });

  it('refuses a setting that the files do not hold, such as a placeholder', async () => {
    const found = await multiMarkdown(await blankProject());
    expect(() =>
      setFormatSetting(found, { id: 'placeholders-items/escape', at: COUNT_NOTES }, 'Yes'),
    ).toThrow(EditError);
  });
});
