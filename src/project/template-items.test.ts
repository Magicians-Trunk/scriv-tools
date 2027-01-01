import { describe, expect, it } from 'vite-plus/test';
import { addItem } from '../binder/binder-place.ts';
import { projectDocuments } from '../document/document.ts';
import { markupText } from '../rtf/markup.ts';
import { textBytes } from './files.ts';
import { memoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { draftFolder, flatten, openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { saveProject } from './save.ts';
import { takeSnapshot } from './snapshots.ts';
import { defaultTemplateFor, newFromTemplate, templatesFolder } from './template-items.ts';
import { MACHINE } from '../../test/written-on.ts';
import { isThere } from './file-reads.ts';

/** An RTF document with a paragraph of text, which can hold links as written. */
const rtf = (body: string) =>
  `{\\rtf1\\ansi\\ansicpg1252\\cocoartf2822\n{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;}\n` +
  `{\\colortbl;\\red255\\green255\\blue255;}\n\\pard\\pardirnatural\\partightenfactor0\n\n` +
  `\\f0\\fs24 \\cf0 ${body}}`;
const link = (id: string, words: string) =>
  `{\\field{\\*\\fldinst{HYPERLINK "scrivlnk://${id}"}}{\\fldrslt ${words}}}`;

/** Writes one of an item's files. */
const put = ({ dir, files }: Project, id: string, file: string, text: string) =>
  files.writeAll([[`${dir}/Files/Data/${id}/${file}`, textBytes(text)]]);

const text = async (made: Project, id: string, part: 'content' | 'notes' = 'content') =>
  (await projectDocuments(made.dir, made.files).promises.text(id, part)).paragraphs
    .map(({ content }) => markupText(content))
    .join('\n');

const LONG_AGO = new Date(Date.UTC(2026, 0, 2));
const NOW = new Date(Date.UTC(2026, 10, 17, 12));

/**
 * A project with a Draft page, Intro, and a Templates folder: a Record, with text, notes, a
 * synopsis, a snapshot and bookmarks, and a Pair folder of two pages, one linking to the other,
 * whose new subdocuments are Records.
 */
async function withTemplates() {
  const files = memoryFiles();
  const project = await createProject('/work', 'Records', MACHINE, files);
  const draft = draftFolder(project);
  const intro = addItem(project, 'Text', 'Intro', { parent: draft }, LONG_AGO);
  const folder = addItem(project, 'Folder', 'Templates', { index: 2 }, LONG_AGO);
  project.templateFolderId = folder.id;
  const record = addItem(project, 'Text', 'Record', { parent: folder }, LONG_AGO);
  const pair = addItem(project, 'Folder', 'Pair', { parent: folder }, LONG_AGO);
  const first = addItem(project, 'Text', 'First', { parent: pair }, LONG_AGO);
  const second = addItem(project, 'Text', 'Second', { parent: pair }, LONG_AGO);
  pair.defaultChildTemplateId = record.id;
  record.textSettings = { textSelection: [0, 6] };
  record.bookmarks = [
    { binderId: intro.id, title: 'Intro' },
    { destination: 'https://example.com', title: 'Web' },
  ];
  first.bookmarks = [{ binderId: second.id, title: '' }];
  await put(project, record.id, 'content.rtf', rtf('Decide.'));
  await put(project, record.id, 'notes.rtf', rtf('Why it matters.'));
  await put(project, record.id, 'synopsis.txt', 'A record.');
  await put(
    project,
    first.id,
    'content.rtf',
    rtf(`${link(second.id, 'Next')} and ${link(intro.id, 'Intro')}`),
  );
  await saveProject(project);
  await takeSnapshot(project.dir, record.id, 'Before', LONG_AGO, files.promises);
  return { project, files, intro, folder, record, pair, first, second };
}

describe('the Templates folder', () => {
  it('is the folder the project names, with its templates under it', async () => {
    const { project, folder } = await withTemplates();
    expect(templatesFolder(project)).toBe(folder);
    expect(folder.children.map(({ title }) => title)).toEqual(['Record', 'Pair']);
  });

  it('is none when the project names none, or an item no longer in the binder', async () => {
    const { project } = await withTemplates();
    project.templateFolderId = 'GONE';
    expect(templatesFolder(project)).toBeUndefined();
    delete project.templateFolderId;
    expect(templatesFolder(project)).toBeUndefined();
  });
});

describe('a new item from a template', () => {
  it('copies its text, the words chosen, notes and synopsis into a new item, saved where asked', async () => {
    const { project, files, record } = await withTemplates();
    const draft = draftFolder(project);
    const { id, documents } = await newFromTemplate(project, record.id, { parent: draft }, NOW);
    await saveProject(project, { documents });
    const reopened = await openInMemory(project.dir, files);
    expect(id).not.toBe(record.id);
    const made = draftFolder(reopened).children.at(-1)!;
    expect(made).toMatchObject({ id, title: 'Record', textSettings: { textSelection: [0, 6] } });
    expect(await text(reopened, id)).toBe('Decide.');
    expect(await text(reopened, id, 'notes')).toBe('Why it matters.');
    expect(await projectDocuments(reopened.dir, files).promises.synopsis(id)).toBe('A record.');
  });

  it('is created now, and keeps its bookmarks, to items outside it too', async () => {
    const { project, record, intro } = await withTemplates();
    const { id } = await newFromTemplate(project, record.id, { parent: draftFolder(project) }, NOW);
    const made = flatten(project.binder).find((item) => item.id === id)!;
    expect(made.created).toBe(made.modified);
    expect(made.created).not.toBe(record.created);
    expect(made.created).toMatch(/^2026-11-17 /u);
    expect(made.bookmarks).toEqual([
      { binderId: intro.id, title: 'Intro' },
      { destination: 'https://example.com', title: 'Web' },
    ]);
  });

  it('leaves its snapshots behind', async () => {
    const { project, files, record } = await withTemplates();
    const { id } = await newFromTemplate(project, record.id, { parent: draftFolder(project) }, NOW);
    expect(await isThere(files.promises, `${project.dir}/Snapshots/${record.id}.snapshots`)).toBe(
      true,
    );
    expect(await isThere(files.promises, `${project.dir}/Snapshots/${id}.snapshots`)).toBe(false);
  });

  it('copies a group with the items under it, linking and bookmarking the copies, and keeps its default template', async () => {
    const { project, files, record, pair, intro } = await withTemplates();
    const { id, documents } = await newFromTemplate(
      project,
      pair.id,
      { parent: draftFolder(project) },
      NOW,
    );
    await saveProject(project, { documents });
    const made = flatten(project.binder).find((item) => item.id === id)!;
    const [first, second] = made.children;
    expect(made.children.map(({ title }) => title)).toEqual(['First', 'Second']);
    expect(made.defaultChildTemplateId).toBe(record.id);
    expect(first!.bookmarks).toEqual([{ binderId: second!.id, title: '' }]);
    const targets = (
      await projectDocuments(project.dir, files).promises.text(first!.id)
    ).paragraphs.flatMap(({ content }) =>
      content.flatMap((node) => (node.kind === 'link' ? [node.target] : [])),
    );
    expect(targets).toEqual([
      { kind: 'document', id: second!.id },
      { kind: 'document', id: intro.id },
    ]);
    expect(pair.children.map(({ title }) => title)).toEqual(['First', 'Second']);
    expect(second!.created).toMatch(/^2026-11-17 /u);
  });

  it('leaves the template as it was', async () => {
    const { project, record, pair } = await withTemplates();
    const before = structuredClone([record, pair]);
    await newFromTemplate(project, pair.id, { parent: draftFolder(project) }, NOW);
    await newFromTemplate(project, record.id, { parent: draftFolder(project) }, NOW);
    expect([record, pair]).toEqual(before);
  });

  it('refuses a project with no Templates folder, and changes nothing', async () => {
    const { project, record } = await withTemplates();
    delete project.templateFolderId;
    const before = structuredClone(project.binder);
    await expect(() =>
      newFromTemplate(project, record.id, { parent: draftFolder(project) }),
    ).rejects.toThrow('The project has no Templates folder.');
    expect(project.binder).toEqual(before);
  });

  it('refuses the Templates folder itself, an item outside it and one not in the binder', async () => {
    const { project, folder, intro } = await withTemplates();
    const before = structuredClone(project.binder);
    for (const id of [folder.id, intro.id, 'GONE']) {
      await expect(() =>
        newFromTemplate(project, id, { parent: draftFolder(project) }),
      ).rejects.toThrow(`No template in "Templates" has the ID ${id}.`);
    }
    expect(project.binder).toEqual(before);
  });

  it('names an untitled Templates folder by its ID', async () => {
    const { project, folder, intro } = await withTemplates();
    delete folder.title;
    await expect(() =>
      newFromTemplate(project, intro.id, { parent: draftFolder(project) }),
    ).rejects.toThrow(`No template in "${folder.id}" has the ID ${intro.id}.`);
  });

  it('refuses a place that is not there, and changes nothing', async () => {
    const { project, record } = await withTemplates();
    const before = structuredClone(project.binder);
    await expect(() => newFromTemplate(project, record.id, { index: 99 })).rejects.toThrow(
      'no place 99',
    );
    expect(project.binder).toEqual(before);
  });
});

/** The project, with a Chapter in the Draft whose new texts are Records, and a Scene folder in it. */
async function withDefaults() {
  const made = await withTemplates();
  const draft = draftFolder(made.project);
  const chapter = addItem(made.project, 'Folder', 'Chapter', { parent: draft }, LONG_AGO);
  const scene = addItem(made.project, 'Folder', 'Scene', { parent: chapter }, LONG_AGO);
  chapter.defaultChildTemplateId = made.record.id;
  return { ...made, draft, chapter, scene };
}

describe("a folder's default template", () => {
  it("is the folder's own, or the nearest folder's above it", async () => {
    const { project, chapter, scene, record } = await withDefaults();
    expect(defaultTemplateFor(project, chapter)).toBe(record);
    expect(defaultTemplateFor(project, scene)).toBe(record);
  });

  it('is overridden by a nearer folder naming another, a template under a group among them', async () => {
    const { project, scene, pair, first } = await withDefaults();
    scene.defaultChildTemplateId = pair.id;
    expect(defaultTemplateFor(project, scene)).toBe(pair);
    scene.defaultChildTemplateId = first.id;
    expect(defaultTemplateFor(project, scene)).toBe(first);
  });

  it("is a text group's own, as a folder's is, and cascades to the texts under it", async () => {
    const { project, scene, pair, record } = await withDefaults();
    const beat = addItem(project, 'Text', 'Beat', { parent: scene }, LONG_AGO);
    const step = addItem(project, 'Text', 'Step', { parent: beat }, LONG_AGO);
    expect(defaultTemplateFor(project, beat)).toBe(record);
    beat.defaultChildTemplateId = pair.id;
    expect(defaultTemplateFor(project, beat)).toBe(pair);
    expect(defaultTemplateFor(project, step)).toBe(pair);
  });

  it('is none at the root level, in a folder with none above it, or with no Templates folder', async () => {
    const { project, draft, chapter } = await withDefaults();
    expect(defaultTemplateFor(project, undefined)).toBeUndefined();
    expect(defaultTemplateFor(project, draft)).toBeUndefined();
    delete project.templateFolderId;
    expect(defaultTemplateFor(project, chapter)).toBeUndefined();
  });

  it('is none when the nearest folder naming one names what is no longer a template', async () => {
    const { project, chapter, scene, intro, folder } = await withDefaults();
    scene.defaultChildTemplateId = intro.id;
    expect(defaultTemplateFor(project, scene)).toBeUndefined();
    chapter.defaultChildTemplateId = folder.id;
    expect(defaultTemplateFor(project, chapter)).toBeUndefined();
  });
});
