import * as path from 'pathe';
import { describe, expect, it } from 'vite-plus/test';
import { addItem, placeAt } from '../binder/binder-place.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { projectDocuments } from '../document/document.ts';
import { markupText } from '../rtf/markup.ts';
import { copiedFileOf, copyItems } from './copy-items.ts';
import { filesUnderAsync, textBytes } from './files.ts';
import type { FileReads } from './file-reads.ts';
import { diskCalls } from './local-files.ts';
import { memoryFiles } from './memory-files.ts';
import type { MemoryFiles } from './memory-files.ts';
import { createProject } from './new-project.ts';
import { draftFolder, flatten, openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { addCustomField } from './project-lists.ts';
import { pasteItems } from './paste-items.ts';
import { listFormats } from '../compile/compile-format.ts';
import { sectionSettings } from './section-settings.ts';
import { linksLeftBehind } from './links-left-behind.ts';
import { saveProject } from './save.ts';
import { readSearchIndex, SEARCH_INDEX } from './search-index.ts';
import { readSnapshots, snapshotIndexesFile, takeSnapshot } from './snapshots.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { readXmlAsync } from '../xml/xml.ts';
import { MACHINE } from '../../test/written-on.ts';
import { fixtureFiles } from '../../test/fixture.ts';
import { emptyMetadata } from '../binder/binder-item.ts';

/** An RTF document with a paragraph of text, which can hold links and style markers as written. */
const rtf = (body: string) =>
  `{\\rtf1\\ansi\\ansicpg1252\\cocoartf2822\n{\\fonttbl\\f0\\fswiss\\fcharset0 Helvetica;}\n` +
  `{\\colortbl;\\red255\\green255\\blue255;}\n\\pard\\pardirnatural\\partightenfactor0\n\n` +
  `\\f0\\fs24 \\cf0 ${body}}`;
const link = (id: string, words: string) =>
  `{\\field{\\*\\fldinst{HYPERLINK "scrivlnk://${id}"}}{\\fldrslt ${words}}}`;

/** A new project in memory, its items made by `furnish`. */
async function project(
  name: string,
  furnish: (made: Project) => Promise<void> | void = () => undefined,
) {
  const files = memoryFiles();
  const made = await createProject('/work', name, MACHINE, files);
  await furnish(made);
  await saveProject(made);
  return { project: made, files };
}

const FIXTURES = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures');

/** A snapshot.indexes as Scrivener writes it. */
const SCRIVENER_SEARCHED = path.join(
  FIXTURES,
  'scrivener-snapshots',
  '9A858B28-B1DB-469C-833D-8ACA106361DA.snapshots',
  'snapshot.indexes',
);

/** A fixture project, read into memory. */
async function fixture(name: string) {
  const dir = `/work/${name}.scriv`;
  const read = await filesUnderAsync(diskCalls, path.join(FIXTURES, `${name}.scriv`));
  const files = memoryFiles(read.map(([file, bytes]) => [path.join(dir, file), bytes]));
  return { project: await openInMemory(dir, files), files };
}

/** A snapshot.indexes, read. */
const searchedIn = async (files: Pick<FileReads, 'readFile'>, file: string) =>
  snapshotIndexesFile.read(await readXmlAsync(file, 'SnapshotIndexes', files), newUnread());

/** The items with a folder of files of their own under `Files/Data`. */
const dataFolders = ({ dir, files }: Project) => files.promises.readdir(`${dir}/Files/Data`);

/** Writes one of an item's files. */
const put = ({ dir, files }: Project, id: string, file: string, text: string | Uint8Array) =>
  files.writeAll([
    [`${dir}/Files/Data/${id}/${file}`, typeof text === 'string' ? textBytes(text) : text],
  ]);

const byTitle = (made: Project, title: string) =>
  flatten(made.binder).find((item) => item.title === title)!;
const text = async (made: Project, id: string, part: 'content' | 'notes' = 'content') =>
  (await projectDocuments(made.dir, made.files).promises.text(id, part)).paragraphs
    .map(({ content }) => markupText(content))
    .join('\n');
const titles = (items: BinderItem[]) => items.map(({ title }) => title);
const snapshot = (files: MemoryFiles) => new Map([...files.all()].map(([f, b]) => [f, [...b]]));

/** A snapshot index naming no styles, as Scrivener writes one for a PDF. */
const PDF_SNAPSHOTS =
  '<?xml version="1.0" encoding="UTF-8"?>\n<Snapshots Version="1.0"><Snapshot>' +
  '<Date>2026-11-16 01:00:00 -0500</Date></Snapshot></Snapshots>';

/** The source: Draft holds Chapter (a folder with Scene and Aside), Lone, and a PDF in Research. */
async function source() {
  return await project('Source', async (made) => {
    const draft = draftFolder(made);
    const chapter = addItem(made, 'Folder', 'Chapter', { parent: draft });
    const scene = addItem(made, 'Text', 'Scene', { parent: chapter });
    const aside = addItem(made, 'Text', 'Aside', { parent: chapter });
    const lone = addItem(made, 'Text', 'Lone', { parent: draft });
    await put(
      made,
      scene.id,
      'content.rtf',
      rtf(`See ${link(aside.id, 'aside')} and ${link(lone.id, 'lone')}.`),
    );
    await put(made, scene.id, 'notes.rtf', rtf(`Note on ${link(aside.id, 'it')}.`));
    await put(made, scene.id, 'synopsis.txt', 'A scene.');
    await put(made, aside.id, 'content.rtf', rtf('Aside words.'));
    await put(made, lone.id, 'content.rtf', rtf('Lone words.'));
    await put(made, aside.id, 'notes.rtf', rtf(`On the ${link('ABSENT', 'web')}.`));
    await put(
      made,
      lone.id,
      'notes.rtf',
      rtf('{\\field{\\*\\fldinst{HYPERLINK "https://example.com"}}{\\fldrslt web}}'),
    );
    delete aside.metadata;
    lone.corkboardAndOutliner = {};
    chapter.corkboardAndOutliner = {
      selectedSubdocumentIds: [scene.id, lone.id],
      expandedIds: [aside.id],
      corkboard: {
        arrangement: 'Freeform',
        freeformDocuments: [
          { position: [0, 0], timeStamp: '1', binderId: scene.id },
          { position: [1, 1], timeStamp: '2', binderId: lone.id },
        ],
      },
    };
    scene.bookmarks = [
      { binderId: aside.id, title: '' },
      { binderId: lone.id, title: '' },
      { destination: 'https://example.com', title: 'Web' },
    ];
    const research = made.binder.find(({ type }) => type === 'ResearchFolder')!;
    const pdf = addItem(made, 'Text', 'Paper', { parent: research });
    pdf.type = 'PDF';
    pdf.metadata = { ...emptyMetadata(), fileExtension: 'pdf' };
    await put(made, pdf.id, 'content.pdf', new Uint8Array([37, 80, 68, 70, 0, 255]));
    await made.files.writeAll([
      [`${made.dir}/Snapshots/${pdf.id}.snapshots/index.xml`, textBytes(PDF_SNAPSHOTS)],
    ]);
  });
}

describe('copying items to another project', () => {
  it('copies an item that has no snapshots from a project on the disk', async () => {
    const { dir, files } = fixtureFiles({ items: [{ id: 'LONE', title: 'Lone', text: 'Words.' }] });
    const copied = await copyItems(await openInMemory(dir, files), ['LONE']);
    expect(copied.files.map(([file]) => file)).toEqual(['Files/Data/LONE/content.rtf']);
  });

  it('copies a document with its text, notes and synopsis under a new ID, and saves it indexed', async () => {
    const from = await source();
    const to = await project('Target');
    const indexes = `${to.project.dir}/${SEARCH_INDEX}`;
    await to.files.writeAll([
      [indexes, textBytes('<SearchIndexes Version="1.0"><Documents/></SearchIndexes>')],
    ]);
    const scene = byTitle(from.project, 'Scene');
    const copied = await copyItems(from.project, [scene.id]);
    const draft = draftFolder(to.project);
    const pasted = await pasteItems(to.project, copied, { parent: draft });
    await saveProject(to.project, { documents: pasted.documents });
    const reopened = await openInMemory(to.project.dir, to.files);
    const [id] = pasted.ids;
    expect(id).not.toBe(scene.id);
    expect(draftFolder(reopened).children.at(-1)).toMatchObject({ id, title: 'Scene' });
    expect(await text(reopened, id!)).toBe('See aside and lone.');
    expect(await text(reopened, id!, 'notes')).toBe('Note on it.');
    expect(await projectDocuments(reopened.dir, to.files).promises.synopsis(id!)).toBe('A scene.');
    const index = readSearchIndex(await to.files.promises.readFile(indexes));
    expect(
      'index' in index && index.index.documents.find((entry) => entry.id === id),
    ).toMatchObject({
      title: 'Scene',
    });
  });

  it('copies a folder with what is under it, and an item under one copied only once', async () => {
    const from = await source();
    const to = await project('Target');
    const chapter = byTitle(from.project, 'Chapter');
    const lone = byTitle(from.project, 'Lone');
    const ids = [lone.id, byTitle(from.project, 'Aside').id, chapter.id];
    const copied = await copyItems(from.project, ids);
    expect(copied.items.map(({ title }) => title)).toEqual(['Chapter', 'Lone']);
    const draft = draftFolder(to.project);
    const first = draft.children[0]!;
    const pasted = await pasteItems(to.project, copied, placeAt(to.project, first, 'before'));
    expect(titles(draft.children)).toEqual(['Chapter', 'Lone', first.title]);
    expect(titles(draft.children[0]!.children)).toEqual(['Scene', 'Aside']);
    expect(pasted.ids).toEqual([draft.children[0]!.id, draft.children[1]!.id]);
    const fresh = flatten(draft.children.slice(0, 2)).map(({ id }) => id);
    expect(fresh.some((id) => flatten(from.project.binder).some((item) => item.id === id))).toBe(
      false,
    );
  });

  it('names the copied items that link to items left behind, and how many times', async () => {
    const from = await source();
    const scene = byTitle(from.project, 'Scene');
    const aside = byTitle(from.project, 'Aside');
    const chapter = byTitle(from.project, 'Chapter');
    expect(await linksLeftBehind(await copyItems(from.project, [chapter.id]))).toEqual([
      { id: scene.id, title: 'Scene', links: 1, words: ['lone'] },
      { id: aside.id, title: 'Aside', links: 1, words: ['web'] },
    ]);
    const lone = byTitle(from.project, 'Lone');
    expect(await linksLeftBehind(await copyItems(from.project, [lone.id]))).toEqual([]);
  });

  it('names an untitled copied item that links to items left behind with an empty title', async () => {
    const from = await source();
    const lone = byTitle(from.project, 'Lone');
    const untitled = addItem(from.project, 'Text', undefined, {
      parent: draftFolder(from.project),
    });
    await put(from.project, untitled.id, 'content.rtf', rtf(`See ${link(lone.id, 'lone')}.`));
    expect(await linksLeftBehind(await copyItems(from.project, [untitled.id]))).toEqual([
      { id: untitled.id, title: '', links: 1, words: ['lone'] },
    ]);
  });

  it('takes out links to items left behind when asked, keeping their words', async () => {
    const from = await source();
    const to = await project('Target');
    const chapter = byTitle(from.project, 'Chapter');
    const lone = byTitle(from.project, 'Lone');
    const asideFrom = byTitle(from.project, 'Aside');
    await put(
      from.project,
      asideFrom.id,
      'content.rtf',
      rtf('{\\field{\\*\\fldinst{HYPERLINK "scrivcmt://C"}}{\\fldrslt Aside}} words.'),
    );
    await put(
      from.project,
      asideFrom.id,
      'content.comments',
      '<?xml version="1.0" encoding="UTF-8"?>\n<Comments>\n    <Comment ID="C" Color="0.1 0.2 0.3">' +
        `<![CDATA[${rtf(`About ${link(lone.id, 'lone')}.`)}]]></Comment>\n</Comments>\n`,
    );
    const pasted = await pasteItems(
      to.project,
      await copyItems(from.project, [chapter.id]),
      { parent: draftFolder(to.project) },
      'remove',
    );
    await saveProject(to.project, { documents: pasted.documents });
    const scene = byTitle(to.project, 'Scene');
    const aside = byTitle(to.project, 'Aside');
    const links = async (id: string, part: 'content' | 'notes') =>
      (await projectDocuments(to.project.dir, to.files).promises.text(id, part)).paragraphs.flatMap(
        ({ content }) => content.flatMap((node) => (node.kind === 'link' ? [node.target] : [])),
      );
    expect(await links(scene.id, 'content')).toEqual([{ kind: 'document', id: aside.id }]);
    expect(await text(to.project, scene.id)).toBe('See aside and lone.');
    expect(await links(aside.id, 'notes')).toEqual([]);
    expect(await text(to.project, aside.id, 'notes')).toBe('On the web.');
    const [comment] = (await projectDocuments(to.project.dir, to.files).promises.text(aside.id))
      .comments;
    const said = comment!.text.paragraphs.flatMap(({ content }) => content);
    expect([markupText(said), said.some((node) => node.kind === 'link')]).toEqual([
      'About lone.',
      false,
    ]);
    expect(pasted.linksOut).toBe(3);
  });

  it("takes out a comment's links to items left behind, keeping its words", async () => {
    const from = await source();
    const to = await project('Target');
    const scene = byTitle(from.project, 'Scene');
    const noted = addItem(from.project, 'Text', 'Noted', { parent: draftFolder(from.project) });
    await put(from.project, noted.id, 'content.rtf', rtf('Commented.'));
    const comment = `<Comment ID="C1" Color="1 1 0"><![CDATA[${rtf(`On ${link(scene.id, 'the scene')}.`)}]]></Comment>`;
    await put(from.project, noted.id, 'content.comments', `<Comments>${comment}</Comments>`);
    const copied = await copyItems(from.project, [noted.id]);
    expect(await linksLeftBehind(copied)).toEqual([
      { id: noted.id, title: 'Noted', links: 1, words: ['the scene'] },
    ]);
    const pasted = await pasteItems(
      to.project,
      copied,
      { parent: draftFolder(to.project) },
      'remove',
    );
    await saveProject(to.project, { documents: pasted.documents });
    const [taken] = (
      await projectDocuments(to.project.dir, to.files).promises.text(pasted.ids[0]!, 'content')
    ).comments;
    const words = taken!.text.paragraphs.map(({ content }) => content);
    expect(words.flat().some((node) => node.kind === 'link')).toBe(false);
    expect(words.map((content) => markupText(content)).join('\n')).toBe('On the scene.');
    expect(pasted.linksOut).toBe(1);
  });

  it('points links and bookmarks between the copies at them, and leaves those out as they are', async () => {
    const from = await source();
    const to = await project('Target');
    const chapter = byTitle(from.project, 'Chapter');
    const lone = byTitle(from.project, 'Lone');
    const pasted = await pasteItems(to.project, await copyItems(from.project, [chapter.id]), {
      parent: draftFolder(to.project),
    });
    await saveProject(to.project, { documents: pasted.documents });
    const scene = byTitle(to.project, 'Scene');
    const aside = byTitle(to.project, 'Aside');
    const document = await projectDocuments(to.project.dir, to.files).promises.text(scene.id);
    const targets = document.paragraphs.flatMap(({ content }) =>
      content.flatMap((node) => (node.kind === 'link' ? [node.target] : [])),
    );
    expect(targets).toEqual([
      { kind: 'document', id: aside.id },
      { kind: 'document', id: lone.id },
    ]);
    expect(pasted.linksOut).toBe(2);
    expect(byTitle(to.project, 'Chapter').corkboardAndOutliner).toEqual({
      selectedSubdocumentIds: [scene.id],
      expandedIds: [aside.id],
      corkboard: {
        arrangement: 'Freeform',
        freeformDocuments: [{ position: [0, 0], timeStamp: '1', binderId: scene.id }],
      },
    });
    expect(aside.metadata).toBeUndefined();
    expect(scene.bookmarks).toEqual([
      { binderId: aside.id, title: '' },
      { destination: 'https://example.com', title: 'Web' },
    ]);
    expect(pasted.bookmarksDropped).toBe(1);
  });

  it("names the copy in Scrivener's search index of its snapshots", async () => {
    const from = await source();
    const to = await project('Target');
    const paper = byTitle(from.project, 'Paper');
    const searched = `${from.project.dir}/Snapshots/${paper.id}.snapshots/snapshot.indexes`;
    await from.files.writeAll([[searched, await diskCalls.readFile(SCRIVENER_SEARCHED)]]);
    const research = to.project.binder.find(({ type }) => type === 'ResearchFolder')!;
    const {
      ids: [id],
    } = await pasteItems(to.project, await copyItems(from.project, [paper.id]), {
      parent: research,
    });
    const copy = `${to.project.dir}/Snapshots/${id}.snapshots/snapshot.indexes`;
    const { binderId, ...rest } = await searchedIn(to.files.promises, copy);
    const { binderId: _was, ...before } = await searchedIn(diskCalls, SCRIVENER_SEARCHED);
    expect([binderId, rest]).toEqual([id, before]);
  });

  it('copies a research file byte for byte, with its snapshots', async () => {
    const from = await source();
    const to = await project('Target');
    const paper = byTitle(from.project, 'Paper');
    const research = to.project.binder.find(({ type }) => type === 'ResearchFolder')!;
    const {
      ids: [id],
    } = await pasteItems(to.project, await copyItems(from.project, [paper.id]), {
      parent: research,
    });
    expect([
      ...(await to.files.promises.readFile(`${to.project.dir}/Files/Data/${id}/content.pdf`)),
    ]).toEqual([37, 80, 68, 70, 0, 255]);
    const index = await to.files.promises.readFile(
      `${to.project.dir}/Snapshots/${id}.snapshots/index.xml`,
    );
    expect(new TextDecoder().decode(index)).toBe(PDF_SNAPSHOTS);
    expect(byTitle(to.project, 'Paper')).toMatchObject({
      type: 'PDF',
      metadata: { fileExtension: 'pdf' },
    });
  });

  it('leaves the project copied from as it was', async () => {
    const from = await source();
    const before = snapshot(from.files);
    const binder = structuredClone(from.project.binder);
    const to = await project('Target');
    const copied = await copyItems(from.project, [byTitle(from.project, 'Chapter').id]);
    const pasted = await pasteItems(to.project, copied, { parent: draftFolder(to.project) });
    await saveProject(to.project, { documents: pasted.documents });
    expect(snapshot(from.files)).toEqual(before);
    expect(from.project.binder).toEqual(binder);
  });
});

/** A source whose Lone item has a label, status, keywords, custom values and a section type. */
async function labelled() {
  return await project('Source', (made) => {
    const lone = addItem(made, 'Text', 'Lone', { parent: draftFolder(made) });
    const { labels } = made.labelSettings;
    labels.push({ id: '7', name: 'Mauve', color: [0.5, 0.2, 0.6] }, { id: '8', name: 'Teal' });
    made.statusSettings.statuses.push({ id: '9', name: 'Polished' }, { id: '10', name: 'Done' });
    made.keywords = [
      {
        id: '0',
        title: 'Night',
        color: [0, 0, 1],
        children: [{ id: '1', title: 'Rain', color: [0, 1, 0], children: [] }],
      },
    ];
    const note = addCustomField(made, 'Note');
    const mood = addCustomField(made, 'Mood', 'List');
    const lost = addCustomField(made, 'Lost');
    made.customFields.find(({ id }) => id === mood)!.listOptions = {
      none: 'None',
      options: [
        { id: '0', name: 'Calm' },
        { id: '1', name: 'Wild' },
      ],
    };
    made.sectionTypes.definitions.push(
      { id: 'S-SCENE', name: 'Scene' },
      { id: 'S-GONE', name: 'Gone' },
    );
    lone.metadata = {
      ...emptyMetadata(),
      labelId: '7',
      statusId: '9',
      sectionType: { id: 'S-SCENE', childDefault: 'S-SCENE' },
      custom: { [note]: 'kept', [mood]: '1', [lost]: 'dropped' },
    };
    lone.keywords = ['0', 'UNLISTED', '1'];
    const kind = addCustomField(made, 'Kind', 'List');
    delete made.customFields.find(({ id }) => id === kind)!.listOptions;
    const plain = addItem(made, 'Text', 'Plain', { parent: draftFolder(made) });
    plain.metadata = {
      ...emptyMetadata(),
      labelId: '8',
      custom: { [kind]: '0', ghost: 'x', [mood]: '1' },
    };
    lone.defaultChildTemplateId = 'SOME-TEMPLATE';
  });
}

describe("matching the copies' metadata to the project's lists", () => {
  it('matches each by name, adds what the project lacks, and drops what it has no place for', async () => {
    const from = await labelled();
    const to = await project('Target', (made) => {
      made.labelSettings.labels.push({ id: '3', name: 'Teal' });
      made.statusSettings.statuses.push({ id: '4', name: 'Done' });
      made.keywords = [{ id: '5', title: 'Rain', color: [1, 1, 1], children: [] }];
      addCustomField(made, 'Note');
      addCustomField(made, 'Lost', 'Checkbox');
      const mood = addCustomField(made, 'Mood', 'List');
      made.customFields.find(({ id }) => id === mood)!.listOptions = {
        none: 'None',
        options: [{ id: '0', name: 'Calm' }],
      };
      made.sectionTypes.definitions.push({ id: 'T-SCENE', name: 'Scene' });
    });
    const lone = byTitle(from.project, 'Lone');
    const pasted = await pasteItems(to.project, await copyItems(from.project, [lone.id]), {
      parent: draftFolder(to.project),
    });
    expect(pasted).toMatchObject({ fieldsDropped: ['Lost'], sectionTypesDropped: [] });
    const copy = byTitle(to.project, 'Lone');
    const label = to.project.labelSettings.labels.find(({ name }) => name === 'Mauve')!;
    expect(label.color).toEqual([0.5, 0.2, 0.6]);
    const status = to.project.statusSettings.statuses.find(({ name }) => name === 'Polished')!;
    const night = to.project.keywords!.find(({ title }) => title === 'Night')!;
    expect(night.color).toEqual([0, 0, 1]);
    const field = (title: string) => to.project.customFields.find((each) => each.title === title)!;
    const [note, mood] = [field('Note').id, field('Mood').id];
    const wild = field('Mood').listOptions!.options.find(({ name }) => name === 'Wild')!;
    expect(copy.metadata).toEqual({
      includeInCompile: false,
      labelId: label.id,
      statusId: status.id,
      sectionType: { id: 'T-SCENE' },
      custom: { [note]: 'kept', [mood]: wild.id },
    });
    expect(copy.keywords).toEqual([night.id, '5']);
    expect(copy.defaultChildTemplateId).toBeUndefined();
  });

  it('matches the entries the project has by name, adds a label in the next colour, and drops a section type it lacks', async () => {
    const from = await labelled();
    const to = await project('Target', (made) => {
      made.labelSettings.labels.push({ id: '3', name: 'Mauve' });
      made.statusSettings.statuses.push({ id: '4', name: 'Polished' });
      addCustomField(made, 'Kind', 'List');
      addCustomField(made, 'Mood', 'List');
    });
    const labels = to.project.labelSettings.labels.length;
    const ids = ['Lone', 'Plain'].map((title) => byTitle(from.project, title).id);
    byTitle(from.project, 'Plain').metadata!.custom[
      from.project.customFields.find(({ title }) => title === 'Note')!.id
    ] = '';
    const pasted = await pasteItems(to.project, await copyItems(from.project, ids), {
      parent: draftFolder(to.project),
    });
    expect(pasted).toMatchObject({
      fieldsDropped: ['Note', 'Lost'],
      sectionTypesDropped: ['Scene'],
    });
    const copy = byTitle(to.project, 'Lone');
    expect(copy.metadata).toMatchObject({ labelId: '3', statusId: '4' });
    const blue = to.project.labelSettings.labels.at(-1)!;
    expect(to.project.labelSettings.labels).toHaveLength(labels + 1);
    expect(blue).toMatchObject({ name: 'Teal', color: expect.any(Array) });
    const mood = to.project.customFields.find(({ title }) => title === 'Mood')!;
    expect(mood.listOptions!.options).toEqual([{ id: '0', name: 'Wild' }]);
    expect(byTitle(to.project, 'Plain').metadata).toEqual({
      includeInCompile: false,
      labelId: blue.id,
      custom: { [mood.id]: '0' },
    });
    expect(copy.metadata!.sectionType).toBeUndefined();
  });

  it("names the project's styles by name, and adds those it lacks, with what they say", async () => {
    const from = await project('Source', async (made) => {
      const lone = addItem(made, 'Text', 'Lone', { parent: draftFolder(made) });
      await put(
        made,
        lone.id,
        'content.rtf',
        rtf('<$Scr_Ps::0>Styled<!$Scr_Ps::0> <$Scr_Cs::1>word<!$Scr_Cs::1>'),
      );
      const format = made.styles[0]!.format;
      made.styles.push(
        { name: 'Shared', id: 'S-SHARED', type: 'Para', format },
        { name: 'Theirs', id: 'S-THEIRS', type: 'Char', shortcut: '8', format },
        { name: 'Taken', id: 'T-SHARED', type: 'Para', shortcut: '9', next: 'S-NEXT', format },
        { name: 'Next', id: 'S-NEXT', type: 'Para', next: 'S-SHARED', format },
        { name: 'Self', id: 'S-SELF', type: 'Para', next: 'S-SELF', format },
      );
      await put(made, lone.id, 'content.styles', 'S-SHARED,S-THEIRS,T-SHARED,S-SELF,S-GONE');
    });
    const to = await project('Target', (made) => {
      made.styles.push(
        { name: 'Shared', id: 'T-SHARED', type: 'Para', format: made.styles[0]!.format },
        { name: 'Nine', id: 'T-NINE', type: 'Para', shortcut: '9', format: made.styles[0]!.format },
      );
    });

    const pasted = await pasteItems(
      to.project,
      await copyItems(from.project, [byTitle(from.project, 'Lone').id]),
      { parent: draftFolder(to.project) },
    );
    const named = (name: string) => to.project.styles.find((style) => style.name === name)!;
    const taken = named('Taken');
    expect(taken.id).not.toBe('T-SHARED');
    expect(pasted.documents.get(pasted.ids[0]!)!.content!.styleIds).toEqual([
      'T-SHARED',
      'S-THEIRS',
      taken.id,
      'S-SELF',
      'S-GONE',
    ]);
    expect(named('Theirs')).toMatchObject({ id: 'S-THEIRS', type: 'Char', shortcut: '8' });
    expect(taken).toMatchObject({ type: 'Para', next: 'S-NEXT' });
    expect(taken.shortcut).toBeUndefined();
    expect(named('Next').next).toBe('T-SHARED');
    expect(named('Self').next).toBe('S-SELF');
    expect(to.project.styles.filter(({ name }) => name === 'Shared')).toHaveLength(1);
    expect(pasted.stylesAdded).toEqual(['Theirs', 'Taken', 'Next', 'Self']);
  });
});

/** The Incidents folder of the runbooks, with its two pages, each with a snapshot. */
async function copiedIncidents() {
  const from = await fixture('sample-runbooks');
  const incidents = byTitle(from.project, 'Incidents');
  const pages = incidents.children.map(({ id }) => id);
  for (const id of pages) {
    await takeSnapshot(
      from.project.dir,
      id,
      'Before',
      new Date(Date.UTC(2026, 10, 16)),
      from.files.promises,
    );
  }
  return { from, pages, copied: await copyItems(from.project, [incidents.id]) };
}

describe("copying a fixture project's pages into one that lacks some of its styles", () => {
  it('writes one folder of files for each copy that has files, and no other', async () => {
    const { from, pages, copied } = await copiedIncidents();
    const to = await fixture('basic');
    const before = new Set(await dataFolders(to.project));
    const pasted = await pasteItems(to.project, copied, { parent: draftFolder(to.project) });
    await saveProject(to.project, { documents: pasted.documents });
    const added = (await dataFolders(to.project)).filter((folder) => !before.has(folder));
    const copies = byTitle(to.project, 'Incidents').children.map(({ id }) => id);
    expect(added.toSorted()).toEqual(copies.toSorted());
    expect(added).toHaveLength(pages.length);
    const theirs = await dataFolders(from.project);
    expect(added.some((folder) => theirs.includes(folder))).toBe(false);
  });

  it('points its text and snapshots at the styles of the same names, adding those it lacks', async () => {
    const { from, copied } = await copiedIncidents();
    const to = await fixture('basic');
    const theirs = new Map(from.project.styles.map((style) => [style.name, style]));
    const codeBlock = to.project.styles.find(({ name }) => name === 'Code Block')!.id;
    const pasted = await pasteItems(to.project, copied, { parent: draftFolder(to.project) });
    await saveProject(to.project, { documents: pasted.documents });
    const reopened = await openInMemory(to.project.dir, to.files);
    const names = (ids: string[]) =>
      ids.map((id) => reopened.styles.find((style) => style.id === id)?.name);
    for (const { id } of byTitle(reopened, 'Incidents').children) {
      const { styleIds } = await projectDocuments(reopened.dir, to.files).promises.text(id);
      expect(names(styleIds)).toEqual(['Heading 3', 'Numbered List', 'Code Block']);
      expect(styleIds[2]).toBe(codeBlock);
      const [taken] = await readSnapshots(reopened.dir, id, to.files.promises);
      expect(taken!.styleIds!.split(',')).toEqual(styleIds);
    }
    for (const name of ['Heading 3', 'Numbered List']) {
      const added = reopened.styles.find((style) => style.name === name)!;
      const original = theirs.get(name)!;
      expect(added).toMatchObject({ id: original.id, type: original.type });
      expect(added.format.source).toBe(original.format.source);
    }
    expect(pasted.stylesAdded).toEqual(['Heading 3', 'Numbered List']);
    expect(reopened.styles).toHaveLength(to.project.styles.length);
    expect(to.project.styles.filter(({ name }) => name === 'Code Block')).toHaveLength(1);
  });
});

describe('what a copy refuses', () => {
  it("refuses the binder's own folders, and an item not in the binder", async () => {
    const { project: made } = await source();
    await expect(() => copyItems(made, [draftFolder(made).id])).rejects.toThrow(
      "is one of the binder's own folders",
    );
    await expect(() => copyItems(made, ['NOT-THERE'])).rejects.toThrow(
      'No item in the binder has the ID NOT-THERE.',
    );
  });

  it("refuses a file that is not one of the copied items' own, and changes nothing", async () => {
    const from = await source();
    const to = await project('Target');
    const copied = await copyItems(from.project, [byTitle(from.project, 'Lone').id]);
    const binder = structuredClone(to.project.binder);
    for (const file of [
      'Files/Data/OTHER/content.rtf',
      `Files/Data/${copied.items[0]!.id}/../x`,
      'Settings/x',
    ]) {
      const bad = {
        ...copied,
        files: [...copied.files, [file, new Uint8Array()] as [string, Uint8Array]],
      };
      await expect(
        pasteItems(to.project, bad, { parent: draftFolder(to.project) }),
      ).rejects.toThrow('not one of their own');
    }
    expect(to.project.binder).toEqual(binder);
  });

  it('refuses a snapshot index, or its search index, holding what it does not know, and changes nothing', async () => {
    const searched = textBytes(
      new TextDecoder()
        .decode(await diskCalls.readFile(SCRIVENER_SEARCHED))
        .replace('<Title>', '<Kept/><Title>'),
    );
    const unknown: [string, Uint8Array][] = [
      ['index.xml', textBytes(PDF_SNAPSHOTS.replace('<Date>', '<Kept/><Date>'))],
      ['snapshot.indexes', searched],
    ];
    for (const [name, bytes] of unknown) {
      const from = await source();
      const to = await project('Target');
      const paper = byTitle(from.project, 'Paper');
      await from.files.writeAll([
        [`${from.project.dir}/Snapshots/${paper.id}.snapshots/${name}`, bytes],
      ]);
      const files = new Map(to.files.all());
      const binder = structuredClone(to.project.binder);
      const research = to.project.binder.find(({ type }) => type === 'ResearchFolder')!;
      await expect(
        async () =>
          await pasteItems(to.project, await copyItems(from.project, [paper.id]), {
            parent: research,
          }),
      ).rejects.toThrow(`a write of Snapshots/${paper.id}.snapshots/${name}, which holds`);
      expect([to.project.binder, new Map(to.files.all())]).toEqual([binder, files]);
    }
  });

  it('refuses a place that is not there, and changes nothing', async () => {
    const from = await source();
    const to = await project('Target');
    const copied = await copyItems(from.project, [byTitle(from.project, 'Lone').id]);
    await expect(pasteItems(to.project, copied, { index: 99 })).rejects.toThrow('no place 99');
    expect(flatten(to.project.binder).some(({ title }) => title === 'Lone')).toBe(false);
  });

  it("names an item's files and snapshots, and nothing outside them", () => {
    expect(copiedFileOf('Files/Data/AB-1/content.rtf')?.under('CD-2')).toBe(
      'Files/Data/CD-2/content.rtf',
    );
    expect(copiedFileOf('Snapshots/AB-1.snapshots/x.rtf')?.under('CD-2')).toBe(
      'Snapshots/CD-2.snapshots/x.rtf',
    );
    for (const file of [
      'Files/Data/AB-1/a//b',
      'Files/Data/AB-1/./a',
      'Files/Data/AB-1/a\\b',
      'Files/x',
    ]) {
      expect(copiedFileOf(file)).toBeUndefined();
    }
  });

  it('holds the settings of the format given, whichever the project used last', async () => {
    const { project: made } = await project('Formats');
    const { id } = addItem(made, 'Text', 'One', { parent: draftFolder(made) });
    const formats = await listFormats(made);
    for (const format of formats) {
      expect((await copyItems(made, [id], format)).settings).toEqual(sectionSettings(made, format));
    }
    expect(formats.length).toBeGreaterThan(1);
  });
});
