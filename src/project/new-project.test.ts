import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { blankTemplate } from './blank/blank-template.ts';
import { listFormats, readFormatFile } from '../compile/compile-format.ts';
import { readCompileChoices, setCompileChoices } from '../compile/compile-choices.ts';
import { compileModel } from '../compile/compile.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { styleRoles } from '../markdown/style-mapping.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import { readParagraphs } from '../edit/edit-pieces.ts';
import { memoryFiles } from './memory-files.ts';
import { readModel } from './model.ts';
import { createProject, NEW_PROJECT_FORMAT } from './new-project.ts';
import type { NewProjectOptions } from './new-project.ts';
import { derivedIds } from './project-ids.ts';
import { flatten, openInMemory, projectName } from './project.ts';
import type { Project } from './project.ts';
import { saveProject } from './save.ts';
import { dateStamp } from '../xml/dates.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { heldProject } from '../../test/held-fixture.ts';

const FIXTURES = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures');
const BLANK = path.join(FIXTURES, 'blank.scriv');
/** A format Scrivener accepted. */
/** The format a new project compiles with. */
const compiling = async (project: Project) =>
  (await listFormats(project)).find(({ name }) => name === NEW_PROJECT_FORMAT)!;

const SAMPLE = path.join(
  FIXTURES,
  'basic.scriv/Settings/Compile Formats/Fixture-MultiMarkdown.scrformat',
);
/** The machine the projects are made on, by the name Scrivener gives it. */
const MACHINE = 'Adas-MacBook-Pro';
const UUID = /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/g;

/** When the projects are made. */
const NOW = new Date(2026, 10, 6, 12);
afterEach(() => {
  vi.unstubAllEnvs();
});

/** Each file of a new project as recorded, by its path: its IDs and dates as placeholders. */
const BEFORE = path.join(FIXTURES, 'new-project.json');

async function created(name = 'Some Docs', options: NewProjectOptions = {}) {
  const files = memoryFiles();
  return {
    files,
    project: await createProject('/work', name, MACHINE, files, { now: NOW, ...options }),
  };
}

const keys = (model: object) => Object.keys(model).toSorted();

/** Each style's shortcut digit, by name, for the styles that have the attribute. */
const digits = ({ styles }: { styles: { name: string; shortcut?: string }[] }) =>
  Object.fromEntries(
    styles.flatMap(({ name, shortcut }) => (shortcut === undefined ? [] : [[name, shortcut]])),
  );

const decoded = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** Writes Markdown into a new project's one document, and compiles it. */
async function written(markdown: string) {
  const { project } = await created();
  const model = await readForEditing(project);
  const [item] = project.binder[0]!.children;
  const { edits, problems, refused } = await (
    await typedForms(model, [item!])
  ).itemEdits(item!.id, markdown);
  expect([problems, refused]).toEqual([[], []]);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, edits),
  });
  return { project, item: item!, text: await compileModel(await readModel(project), {}) };
}

/**
 * Each file's text, each ID as a placeholder numbered in the order the files first hold them, and
 * the dates of `NOW` and the day after as placeholders, so the text is the same in any time zone.
 */
function placeholders(files: ReadonlyMap<string, Uint8Array>): Record<string, string> {
  const ids = new Map<string, string>();
  const stamps = [
    [dateStamp(NOW), '<now>'],
    [dateStamp(new Date(NOW.getTime() + 24 * 60 * 60 * 1000)), '<tomorrow>'],
  ] as const;
  const held = [...files.keys()].toSorted().map((file) => {
    let text = decoded(files.get(file)!).replaceAll(UUID, (id) => {
      if (!ids.has(id)) {
        ids.set(id, `<id ${ids.size}>`);
      }
      return ids.get(id)!;
    });
    for (const [stamp, placeholder] of stamps) {
      text = text.replaceAll(stamp, placeholder);
    }
    return [file, text] as const;
  });
  return Object.fromEntries(held);
}

describe('a blank project', () => {
  it('is a template that keeps its styles, the same each time it is made', () => {
    const template = blankTemplate();
    expect(template).toMatchObject({ title: 'Blank', includeStyles: true });
    expect([...template.files.keys()]).toContain('Files/styles.xml');
    expect(blankTemplate()).toEqual(template);
  });

  it('is byte for byte the project recorded, but for its IDs', async () => {
    const { files } = await created();
    const before: unknown = JSON.parse(fs.readFileSync(BEFORE, 'utf8'));
    expect(placeholders(files.all())).toEqual(before);
  });
});

describe('createProject', () => {
  it("gives the styles Scrivener's digits, as a blank Scrivener project has them", async () => {
    const made = digits((await created()).project);
    expect(made).toEqual(digits(await heldProject(BLANK)));
    expect(made).toEqual({
      'Centered Text': '1',
      'Block Quote': '2',
      Caption: '3',
      'Heading 1': '4',
      'Heading 2': '5',
      Attribution: '',
    });
  });

  it('names the project, its file and its compile title', async () => {
    const { files, project } = await created();
    expect(project.dir).toBe('/work/Some Docs.scriv');
    expect(project.file).toBe('/work/Some Docs.scriv/Some Docs.scrivx');
    expect(projectName(project)).toBe('Some Docs');
    expect(project.compileSettings!.projectSettings.metadata!.projectTitle).toBe('Some Docs');
    expect(
      decoded(await files.promises.readFile(`${project.dir}/QuickLook/Preview.html`)),
    ).toContain('Some Docs');
  });

  it('says it was saved on the machine it was made on, which the caller names', async () => {
    const { files, project } = await created();
    expect((await openInMemory(project.file, files)).device).toBe(MACHINE);
  });

  it('keeps no ID of the blank project, and two projects share none', async () => {
    const blankIds = new Set(
      [...blankTemplate().files.values()].flatMap((bytes) => decoded(bytes).match(UUID) ?? []),
    );
    const idsOf = ({ files }: Awaited<ReturnType<typeof created>>) =>
      [...files.all().values()].flatMap((bytes) => decoded(bytes).match(UUID) ?? []);
    const ids = idsOf(await created());
    expect(ids.filter((id) => blankIds.has(id))).toEqual([]);
    const other = new Set(idsOf(await created()));
    expect(ids.filter((id) => other.has(id))).toEqual([]);
  });

  it('gives each section type a layout of its own format', async () => {
    const { project } = await created();
    const { compileSettings, sectionTypes } = project;
    const format = await compiling(project);
    expect(compileSettings!.lastUsedFormats).toEqual({ mmd: format.id });
    expect(compileSettings!.currentFileType).toBe('mmd');
    const chosen = compileSettings!.formats.find(({ id }) => id === format.id)!;
    expect(chosen.sectionLayouts.map(({ typeId }) => typeId)).toEqual(
      sectionTypes.definitions.map(({ id }) => id),
    );
    const layouts = new Map(format.model.sectionLayouts.map(({ id, name }) => [id, name]));
    const folders = new Set(sectionTypes.levels.folders);
    for (const { typeId, layoutId } of chosen.sectionLayouts) {
      expect(layouts.get(layoutId)).toBe(folders.has(typeId) ? 'Folder Title' : 'Text Only');
    }
  });

  it('starts a compile with the text, having no metadata for the place its format keeps', async () => {
    const { project } = await created();
    const format = await compiling(project);
    expect(readCompileChoices(project).metadata).toEqual([]);
    expect(readFormatDesign(format).projectMetadataAt).toBe(0);
    expect(await compileModel(await readModel(project), {})).toBe('');
    await setCompileChoices(project, { metadata: [{ key: 'Title', value: '<$projecttitle>' }] });
    // The GitHub format writes Pandoc's syntax: the metadata as a YAML block.
    expect(await compileModel(await readModel(project), {})).toBe('---\ntitle: Some Docs\n---\n\n');
  });

  it('converts links, as text from a folder of Markdown needs', async () => {
    const { project } = await created();
    expect(readCompileChoices(project).convertLinks).toBe(true);
  });

  it("has the Blank starter's compile options where it converts no links", async () => {
    const { project } = await created('Some Docs', { convertLinks: false });
    const { options } = project.compileSettings!.projectSettings;
    expect(options).toEqual((await heldProject(BLANK)).compileSettings!.projectSettings.options);
    expect(readCompileChoices(project).convertLinks).toBe(false);
  });

  it('fences code by its style, as the writer typed it, and not by a code blocks style', async () => {
    const { project } = await created();
    const design = readFormatDesign(await compiling(project));
    expect(design.codeBlockStyle).toBe('');
    expect(design.styles.find(({ name }) => name === 'Code Block')).toMatchObject({
      prefix: '```\n',
      suffix: '\n```\n',
      rawMarkup: true,
    });
  });

  it('holds the built-in formats Default, GitHub and MultiMarkdown', async () => {
    const { project } = await created();
    const formats = await listFormats(project);
    expect(formats.map(({ name }) => name)).toEqual(['Default', 'GitHub', 'MultiMarkdown']);
    expect(NEW_PROJECT_FORMAT).toBe('GitHub');
    // GitHub and MultiMarkdown hold all that Scrivener writes in a format.
    for (const format of formats.slice(1)) {
      expect(format.unsupported).toEqual(newUnread());
      expect(keys(format.model)).toEqual(
        expect.arrayContaining(keys((await readFormatFile(SAMPLE)).model)),
      );
    }
  });

  it("holds Default as New Format's clean slate: its eight stock layouts, and no styles", async () => {
    const { project } = await created();
    const found = (await listFormats(project)).find(({ name }) => name === 'Default')!;
    expect(found.unsupported).toEqual(newUnread());
    expect(found.model.sectionLayouts.map(({ name }) => name)).toEqual([
      'Chapter Number',
      'Chapter Number and Text',
      'New Page Heading',
      'New Page Heading and Text',
      'Heading',
      'Text Section with Heading',
      'Text Section',
      'New Page',
    ]);
    expect(found.model.styles).toBeUndefined();
    for (const styleId of ['blockQuoteStyleId', 'codeSpanId', 'captionStyleId']) {
      expect(found.model.mmd).not.toHaveProperty(styleId);
    }
  });

  it("has the styles of the GitHub format's alerts", async () => {
    const { project } = await created();
    const names = project.styles.map(({ name }) => name);
    expect(names).toEqual(
      expect.arrayContaining(['Note', 'Tip', 'Important', 'Warning', 'Caution']),
    );
  });

  it('gives every kind of alert the same indent', async () => {
    const { project } = await created();
    const indents = ['Note', 'Tip', 'Important', 'Warning', 'Caution'].map(
      (name) =>
        project.styles.find((style) => style.name === name)!.format.paragraphs[0]!.format
          .leftIndent,
    );
    expect(new Set(indents)).toEqual(new Set([720]));
  });

  it('opens on its first document, and saving it changes nothing', async () => {
    const { files, project } = await created();
    const [item] = project.binder[0]!.children;
    expect(decoded(await files.promises.readFile(`${project.dir}/Settings/recents.txt`))).toBe(
      item!.id,
    );
    files.takeChanges();
    expect((await saveProject(project)).written).toEqual([]);
  });

  it('has a style for every kind of Markdown', async () => {
    const { project } = await created();
    expect(styleRoles(project)).toEqual({
      headings: {
        1: 'Heading 1',
        2: 'Heading 2',
        3: 'Heading 3',
        4: 'Heading 4',
        5: 'Heading 5',
        6: 'Heading 6',
      },
      quote: 'Block Quote',
      code: 'Code Block',
      languages: {},
      codeSpan: 'Code Span',
      bullet: 'Bullet List',
      numbered: 'Numbered List',
      strong: 'Strong',
      emphasis: 'Emphasis',
    });
  });

  it('compiles what is written as the Markdown it was', async () => {
    const { text, project, item } = await written(
      'Some *light* and **heavy** `code` at [a link](https://example.com).\n\n## A heading\n\n* one\n* two\n\n1. first\n\n> said\n\n```\nrun\n```\n\nThe end.\n',
    );
    // The empty line of a block quote's spacing starts with `> `, as Scrivener writes it.
    expect(text).toBe(
      'Some *light* and **heavy** `code` at [a link](https://example.com).\n\n' +
        '## A heading\n\n* one\n* two\n1. first\n\n> said\n> \n```\nrun\n```\n\nThe end.\n',
    );
    const again = (await typedForms(await readForEditing(project), [item])).markdown;
    expect(again).toContain('Some *light* and **heavy** `code`');
  });

  it('keeps paragraphs apart by their spacing, with no empty paragraph in the document', async () => {
    const { project, item, text } = await written(
      'one\n\ntwo\n\n## three\n\n```\nfour\nfive\n```\n',
    );
    expect(text).toBe('one\n\ntwo\n\n## three\n\n```\nfour\nfive\n```\n');
    const { documents } = await readForEditing(project);
    const paragraphs = readParagraphs(project, await documents.promises.text(item.id));
    expect(paragraphs.filter((paragraph) => paragraph.text.length === 0)).toEqual([]);
  });

  it('goes by the lines of spacing before and after', async () => {
    const { project, item } = await written('one\n\ntwo\n\nthree\n');
    const model = await readModel(project);
    const document = await model.documents.promises.text(item.id);
    document.paragraphs[0]!.format.spaceAfter = 680;
    document.paragraphs[1]!.format.spaceBefore = 240;
    vi.spyOn(model.documents.promises, 'text').mockResolvedValue(document);
    expect(await compileModel(model, {})).toBe('one\n\n\n\n\ntwo\n\nthree\n');
  });

  it('writes both strong and code, and all that a style cannot say', async () => {
    const { text } = await written('**`both`** and ***all*** of it\n\n```\none\ntwo\n```\n');
    expect(text).toContain('`both`');
    expect(text).toContain('**all** of it');
    expect(text).toContain('```\none\ntwo\n```');
  });

  it('keeps a link whose text is code a link, the code span inside it as Scrivener writes one', async () => {
    const markdown = 'See [`compile`](https://example.com) and [a `b` c](https://x.test).\n';
    const { project, item, text } = await written(markdown);
    expect(text).toBe(markdown);
    const rtf = decoded(
      await project.files.promises.readFile(
        path.join(project.dir, 'Files/Data', item.id, 'content.rtf'),
      ),
    );
    expect(rtf).toContain(
      '{\\fldrslt <$Scr_Cs::0>\n\\f1\\fs22 compile\n\\f0\\fs26 <!$Scr_Cs::0>}}',
    );
    expect(rtf).toContain('{\\fldrslt a <$Scr_Cs::0>\n\\f1\\fs22 b\n\\f0\\fs26 <!$Scr_Cs::0> c}}');
    const again = await typedForms(await readForEditing(project), [item]);
    expect(again.markdown).toContain(markdown);
    expect((await again.markdownEdits(again.markdown)).edits).toEqual([]);
  });

  it('puts the code span an import gives a link inside it, so the compile keeps the link', async () => {
    const { project, item } = await written(
      'See [new](https://old.test) and [new](https://x.test).\n',
    );
    const model = await readForEditing(project);
    const markdown = 'See [`new`](https://example.com) and [`new`](https://x.test).\n';
    const { edits, problems, refused } = await (
      await typedForms(model, [item])
    ).itemEdits(item.id, markdown);
    expect([problems, refused]).toEqual([[], []]);
    await saveProject(project, {
      documents: await applyEdits(project, model.documents.promises, edits),
    });
    const rtf = decoded(
      await project.files.promises.readFile(
        path.join(project.dir, 'Files/Data', item.id, 'content.rtf'),
      ),
    );
    expect(rtf).toContain('{\\fldrslt <$Scr_Cs::0>\n\\f1\\fs22 new\n\\f0\\fs26 <!$Scr_Cs::0>}}');
    expect(rtf).not.toMatch(/<\$Scr_Cs::0>\s*\{\\field|\}\}\s*<!\$Scr_Cs/);
    expect(await compileModel(await readModel(project), {})).toBe(markdown);
  });

  it('keeps every empty line inside code, and none at its ends', async () => {
    const { project, item, text } = await written('```\n\none\n\n\ntwo\n\n```\n\nafter\n');
    expect(text).toBe('```\none\n\n\ntwo\n```\n\nafter\n');
    const rtf = decoded(
      await project.files.promises.readFile(
        path.join(project.dir, 'Files/Data', item.id, 'content.rtf'),
      ),
    );
    expect(rtf).toContain('<$Scr_Ps::0>one\\\n\\\n\\\ntwo\\\n');
    const again = await typedForms(await readForEditing(project), [item]);
    expect(again.markdown).toContain('```\none\n\n\ntwo\n```');
    expect((await again.markdownEdits(again.markdown)).edits).toEqual([]);
  });

  it("keeps the fixed IDs of Scrivener's own layouts, in Default and in the choices for it", async () => {
    const { project } = await created();
    const own = (await listFormats(project)).find(({ name }) => name === 'Default')!;
    const ids = own.model.sectionLayouts.map(({ id }) => id);
    const choices = project.compileSettings!.formats.find(({ id }) => id === 'DEFAULT')!;
    const chosen = choices.sectionLayouts.map(({ layoutId }) => layoutId);
    expect(chosen).toEqual(['NEW-PAGE-HEADER-WITH-TEXT', 'TEXT-SECTION']);
    expect(ids).toEqual(expect.arrayContaining(chosen));
  });

  it('stops on a project that is there, and a name no folder can have', async () => {
    const { files } = await created();
    await expect(createProject('/work', 'Some Docs', MACHINE, files)).rejects.toThrow(
      'already there',
    );
    await expect(createProject('/work', '  ', MACHINE, files)).rejects.toThrow(
      'cannot have the name',
    );
    await expect(createProject('/work', 'a/b', MACHINE, files)).rejects.toThrow(
      'cannot have the name',
    );
  });

  it('writes its dates in the offset given, the same in any time zone', async () => {
    const offset = -300;
    const madeIn = async (zone: string) => {
      vi.stubEnv('TZ', zone);
      const files = memoryFiles();
      await createProject('/work', 'Zoned', MACHINE, files, {
        now: NOW,
        ids: derivedIds('zoned'),
        offset,
      });
      return files.all();
    };
    const one = await madeIn('Asia/Kolkata');
    const other = await madeIn('America/Los_Angeles');
    expect(other).toEqual(one);
    const scrivx = await openInMemory('/work/Zoned.scriv', memoryFiles(one));
    expect(scrivx.modified).toBe(dateStamp(NOW, offset));
    expect(flatten(scrivx.binder).map((item) => item.created)).toEqual(
      flatten(scrivx.binder).map(() => dateStamp(NOW, offset)),
    );
  });
});
