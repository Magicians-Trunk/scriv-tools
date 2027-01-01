import { describe, expect, it } from 'vite-plus/test';
import { heldFixture } from '../../test/held-fixture.ts';
import { typedForms } from '../../test/typed-forms.ts';
import { addItem } from '../binder/binder-place.ts';
import { applyEdits, readForEditing } from '../edit/editable.ts';
import { latin1Bytes, textBytes } from './files.ts';
import { memoryFiles } from './memory-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { flatten, openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { readProjectFiles, writeProjectFiles } from './project-files.ts';
import { saveProject } from './save.ts';
import { showItem } from './shown-item.ts';
import { createFromTemplate, readTemplate, writeTemplate } from './template.ts';
import type { Template } from './template.ts';
import { MACHINE } from '../../test/written-on.ts';
import { isThere } from './file-reads.ts';

const INFO = {
  title: 'Every Place',
  category: 'Tests',
  icon: { preset: 'TemplateBlank' },
  includeStyles: true,
};
const MADE = '/new/Mine.scriv';
const LINK = (id: string) =>
  `{\\rtf1\\ansi\\ansicpg1252\\cocoartf2822\n{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;}\n` +
  `{\\colortbl;\\red255\\green255\\blue255;}\n\\pard\\pardirnatural\\partightenfactor0\n\n` +
  `\\f0\\fs24 \\cf0 See {\\field{\\*\\fldinst{HYPERLINK "scrivlnk://${id}"}}{\\fldrslt it}}.}`;

/** Writes Markdown into an item of a project. */
async function write(project: Project, id: string, markdown: string) {
  const model = await readForEditing(project);
  const item = flatten(project.binder).find((each) => each.id === id)!;
  const { edits } = await (await typedForms(model, [item])).itemEdits(id, markdown);
  await saveProject(project, {
    documents: await applyEdits(project, model.documents.promises, edits),
  });
}

/** A project that names its item A, or its front matter, in every place that can name an item. */
async function everyPlace() {
  const files = memoryFiles();
  const project = await createProject('/work', 'Source', MACHINE, files);
  const [draft, research] = project.binder;
  const a = draft!.children[0]!;
  a.title = 'A';
  const b = addItem(project, 'Text', 'B', { parent: draft! });
  const templates = addItem(project, 'Folder', 'Templates', { parent: research! });
  const sheet = addItem(project, 'Text', 'Sheet', { parent: templates });
  const front = addItem(project, 'Folder', 'Front', { parent: research! });
  const back = addItem(project, 'Folder', 'Back', { parent: research! });
  project.templateFolderId = templates.id;
  project.bookmarksFolderId = research!.id;
  a.defaultChildTemplateId = sheet.id;
  b.bookmarks = [
    { binderId: a.id, title: '' },
    { destination: 'https://a.b', title: 'Web' },
  ];
  project.projectBookmarks = [{ binderId: a.id, title: 'A' }];
  project.collections.push({ type: 'Arbitrary', id: 'PICKS', color: [1, 0, 0], title: 'Picks' });
  project.collections.at(-1)!.binderIds = [a.id, b.id];
  draft!.corkboardAndOutliner = {
    selectedSubdocumentIds: [a.id],
    expandedIds: [a.id],
    corkboard: {
      arrangement: 'Freeform',
      freeformDocuments: [{ position: [0.1, 0.2], timeStamp: '1', binderId: a.id }],
    },
  };
  project.externalSyncMap = [{ id: a.id, number: '1' }];
  const matter = {
    defaultFront: { add: true, folderId: front.id },
    defaultBack: { folderId: back.id },
  };
  const perFileType = { pdf: { front: { folderId: front.id } }, epub: { front: { folderId: '' } } };
  project.compileSettings!.formats.push({
    id: 'DEFAULT',
    sectionLayouts: [],
    frontAndBackMatter: { ...matter, perFileType },
  });
  project.compileSettings!.formats.push({ id: 'OTHER', sectionLayouts: [] });
  await saveProject(project);
  await write(project, b.id, `See [A](scrivlnk://${a.id}) and [the web](https://example.com).`);
  const folder = (id: string) => `${project.dir}/Files/Data/${id}`;
  await files.writeAll([[`${folder(b.id)}/notes.rtf`, latin1Bytes(LINK(a.id))]]);
  const comment = `<Comment ID="C1" Color="1 1 0"><![CDATA[${LINK(a.id)}]]></Comment>`;
  await files.writeAll([
    [`${folder(b.id)}/content.comments`, textBytes(`<Comments>${comment}</Comments>`)],
  ]);
  const index = `<SearchIndexes Version="1.0"><Documents><Document ID="${a.id}"><Title>A</Title></Document></Documents></SearchIndexes>`;
  await files.writeAll([[`${project.dir}/Files/search.indexes`, textBytes(index)]]);
  const used = `<UUID Date="2026-11-13 10:00:00 +0000">${a.id}</UUID>`;
  const favourites = `<Favorites Version="1.0"><MoveTo><Recent>${used}</Recent><Popular/></MoveTo></Favorites>`;
  await files.writeAll([[`${project.dir}/Settings/favorites.xml`, textBytes(favourites)]]);
  const sync = `<FolderSyncSettings Version="1.0"><importDestinationUUID Type="String">${a.id}</importDestinationUUID></FolderSyncSettings>`;
  await files.writeAll([[`${project.dir}/Settings/User/folder-sync.settings`, textBytes(sync)]]);
  await showItem(project, a.id);
  const shown = await readProjectFiles(project.dir, files);
  shown.uiState!.editors!.editor1!.outliner!.expandedItems = [a.id];
  await writeProjectFiles(project.dir, shown, files);
  await writeTemplate(project, '/t.scrivtemplate', INFO, files.promises);
  return { files, project, template: await readTemplate('/t.scrivtemplate', files.promises) };
}

/** A template's files, each a copy of its bytes. */
const copied = (template: Template) =>
  new Map([...template.files].map(([file, bytes]) => [file, bytes.slice()]));

/** The project file inside a template, which the new project's replaces. */
const projectFileOf = (template: Template) => `${template.name}.scrivx`;

/** Each of the template's files the project made from it at `dir` does not hold byte for byte. */
async function notKept(files: MemoryFiles, dir: string, template: Template): Promise<string[]> {
  const lost: string[] = [];
  for (const [file, bytes] of template.files) {
    if (file === projectFileOf(template)) {
      continue;
    }
    const at = `${dir}/${file}`;
    const isKept =
      (await isThere(files.promises, at)) &&
      (await files.promises.readFile(at)).every((byte, index) => byte === bytes[index]);
    if (!isKept) {
      lost.push(file);
    }
  }
  return lost;
}

/** The project's IDs and every ID its project file names, as the model reads them. */
const namedIds = (project: Project) => ({
  binder: flatten(project.binder).map(({ id }) => id),
  templateFolder: project.templateFolderId,
  bookmarksFolder: project.bookmarksFolderId,
  projectBookmarks: project.projectBookmarks,
  collections: project.collections.map(({ binderIds }) => binderIds),
  externalSyncMap: project.externalSyncMap,
  compile: project.compileSettings?.formats.map(({ frontAndBackMatter }) => frontAndBackMatter),
});

describe('a project from a template', () => {
  it('keeps every ID the template names, and every file but the project file byte for byte', async () => {
    const { files, project: source, template } = await everyPlace();
    const before = copied(template);
    const made = await createFromTemplate(
      '/new',
      'Mine',
      template,
      { device: MACHINE },
      files.promises,
    );
    expect(template.files).toEqual(before);
    expect(await notKept(files, MADE, template)).toEqual([]);
    expect(namedIds(made)).toEqual(namedIds(source));
    expect(made.identifier).not.toBe(source.identifier);
  });

  it('keeps the IDs of a project Scrivener saved, with its links, index and snapshots', async () => {
    const fixture = heldFixture('outstanding.scriv');
    const files = fixture.held();
    const source = await openInMemory(fixture.dir, files);
    await writeTemplate(source, '/t.scrivtemplate', INFO, files.promises);
    const template = await readTemplate('/t.scrivtemplate', files.promises);
    const made = await createFromTemplate(
      '/new',
      'Mine',
      template,
      { device: MACHINE, keepPlaceholders: true },
      files.promises,
    );
    expect(await notKept(files, MADE, template)).toEqual([]);
    expect(namedIds(made)).toEqual(namedIds(source));
  });

  it.each([
    ['holds no root element', 'not XML at all', '<?xml version="1.0" encoding="UTF-8"?>\n'],
    ['is not well-formed XML', '<SearchIndexes><Documents></SearchIndexes>', '<UIStates'],
  ])(
    'leaves out a search index and window state that %s, which Scrivener makes again',
    async (_, index, state) => {
      const { files, template } = await everyPlace();
      template.files.set('Files/search.indexes', textBytes(index));
      template.files.set('Settings/ui-common.xml', textBytes(state));
      const before = copied(template);
      const made = await createFromTemplate(
        '/new',
        'Mine',
        template,
        { device: MACHINE },
        files.promises,
      );
      expect(template.files).toEqual(before);
      expect(await isThere(files.promises, `${MADE}/Files/search.indexes`)).toBe(false);
      expect(await isThere(files.promises, `${MADE}/Settings/ui-common.xml`)).toBe(false);
      expect(flatten(made.binder).map(({ title }) => title)).toContain('A');
    },
  );
});
