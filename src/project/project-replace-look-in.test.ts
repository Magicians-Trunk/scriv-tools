import * as path from 'pathe';
import { describe, expect, it, vi } from 'vite-plus/test';
import { documentRichText, projectDocuments, readDocumentText } from '../document/document.ts';
import { NotFoundError } from '../edit/edit-pieces.ts';
import { textBytes } from './files.ts';
import { snapshotsFolder } from './item-folders.ts';
import { openInMemory } from './project.ts';
import type { Project } from './project.ts';
import { makeReplace, planReplace, REPLACE_FIELDS } from './project-replace.ts';
import type { ProjectReplace } from './project-replace.ts';
import { searchProject } from './project-search.ts';
import { saveProject } from './save.ts';
import { IndexedTexts } from './indexed-text.ts';
import { plainSearch } from './search-settings.ts';
import { heldSnapshotText } from './snapshot-text.ts';
import { readSnapshots, snapshotFile, snapshotText } from './snapshots.ts';
import {
  itemTitled,
  lookInProject,
  SCRIVENER_ID,
  SCRIVENER_TAKEN,
  withScrivenerSnapshot,
} from '../../test/look-in-project.ts';
import { ARIAL_SETTINGS, STORED_FONT } from '../../test/stored-font.ts';
import type { LookInProject } from '../../test/look-in-project.ts';
import { preferencesPath } from '../rtf/plain-look.ts';
import { isThere } from './file-reads.ts';

/** A replace of the words, as one phrase, in what `affect` names. */
const replace = (
  search: string,
  by: string,
  affect: ProjectReplace['affect'],
  customIds?: string[],
): ProjectReplace => ({
  settings: { ...plainSearch(search), operator: 'Exact' },
  with: by,
  affect,
  ...(customIds ? { customIds } : {}),
});

/** Runs a replace as a session does: planned from the documents as read, made on fresh ones, saved. */
async function replaced({ project }: LookInProject, asked: ProjectReplace) {
  const plan = await planReplace(
    project,
    projectDocuments(project.dir, project.files).promises,
    asked,
  );
  const done = await makeReplace(
    project,
    projectDocuments(project.dir, project.files).promises,
    plan,
  );
  await saveProject(project, { documents: done.changes });
  return { plan, done };
}

/** A snapshot's text, as Scrivener's index of the snapshots would hold it. */
async function snapshotWords(project: Project, id: string, date: string) {
  const rtf = await snapshotText(project.dir, id, { date }, project.files.promises);
  return new IndexedTexts({ project }).of(readDocumentText(rtf));
}

/** The runs of a document's RTF, each with its text and its character formatting. */
const runsOf = (rtf: string) =>
  documentRichText(readDocumentText(rtf)).paragraphs.flatMap(({ content }) => content);

/** The files of the Scrivener fixture's snapshot, and their bytes. */
function scrivenerFiles({ project, files }: LookInProject) {
  const folder = snapshotsFolder(project.dir, SCRIVENER_ID);
  const rtf = path.join(folder, snapshotFile(SCRIVENER_TAKEN));
  const index = path.join(folder, 'snapshot.indexes');
  const bytes = () =>
    Promise.all([rtf, index].map(async (file) => (await files.promises.readFile(file)).slice()));
  return { rtf, index, bytes };
}

/** A project with Scrivener's own snapshot on its one item. */
async function scrivenerProject() {
  const made = await lookInProject([{ title: 'Scrivener' }]);
  await withScrivenerSnapshot(made, itemTitled(made.project, 'Scrivener'));
  return made;
}

/** Items with a value in custom fields of each type. */
const fielded = async () =>
  await lookInProject([
    {
      title: 'Calm one',
      custom: { mood: 'calm, calm', place: '1', done: 'Yes', due: '2026-11-28 09:00:00' },
    },
    { title: 'Other', custom: { mood: 'busy' } },
  ]);

/** A file's bytes as text. */
const decoded = (read: Uint8Array) => new TextDecoder().decode(read);

describe('what Project Replace can change', () => {
  it('names the custom fields and the snapshots, past Scrivener’s titles, text, notes and synopses', () => {
    expect(REPLACE_FIELDS).toEqual([
      'Title',
      'Text',
      'Notes',
      'Synopsis',
      'CustomMetaData',
      'Snapshots',
    ]);
  });
});

describe('Project Replace in custom fields', () => {
  it('changes the text fields it is asked to, and counts each match', async () => {
    const made = await fielded();
    const { plan, done } = await replaced(
      made,
      replace('calm', 'still', ['CustomMetaData'], ['mood']),
    );
    expect(plan.map(({ item, count }) => [item.title, count])).toEqual([['Calm one', 2]]);
    expect(done).toMatchObject({ replaced: 2, left: 0 });
    expect(done.custom).toEqual([
      { item: itemTitled(made.project, 'Calm one'), id: 'mood', was: 'calm, calm' },
    ]);
    const saved = await openInMemory(made.project.dir, made.files);
    expect(itemTitled(saved, 'Calm one').metadata!.custom.mood).toBe('still, still');
  });

  it('changes every text field when it names none', async () => {
    const made = await fielded();
    const { done } = await replaced(made, replace('busy', 'idle', ['CustomMetaData']));
    expect(done.custom.map(({ id, was }) => [id, was])).toEqual([['mood', 'busy']]);
  });

  it('changes no list, checkbox or date field, which hold no text of their own', async () => {
    const made = await fielded();
    const all = ['mood', 'place', 'done', 'due'];
    expect(
      (await replaced(made, replace('Harbour', 'Port', ['CustomMetaData'], all))).plan,
    ).toEqual([]);
    expect((await replaced(made, replace('Yes', 'No', ['CustomMetaData'], all))).plan).toEqual([]);
    expect((await replaced(made, replace('2026', '2027', ['CustomMetaData'], all))).plan).toEqual(
      [],
    );
    expect(itemTitled(made.project, 'Calm one').metadata!.custom).toEqual({
      mood: 'calm, calm',
      place: '1',
      done: 'Yes',
      due: '2026-11-28 09:00:00',
    });
  });

  it('changes no custom field unless asked to, nor one it is not named', async () => {
    const made = await fielded();
    expect(
      (await replaced(made, replace('busy', 'idle', ['Title', 'CustomMetaData'], []))).plan,
    ).toEqual([]);
    expect((await replaced(made, replace('busy', 'idle', ['Title'], ['mood']))).plan).toEqual([]);
  });

  it('changes no field of an item that holds none, nor one the project no longer has', async () => {
    const made = await fielded();
    itemTitled(made.project, 'Calm one').metadata!.custom.gone = 'calm';
    delete itemTitled(made.project, 'Other').metadata;
    expect(
      (await replaced(made, replace('calm', 'still', ['CustomMetaData'], ['gone']))).plan,
    ).toEqual([]);
  });
});

describe('Project Replace in snapshots', () => {
  it('changes the text of each snapshot that matches, and nothing of one that does not', async () => {
    const made = await lookInProject([
      {
        title: 'Story',
        text: ['Sam now'],
        snapshots: [
          { title: 'One', text: ['Sam went out.', 'Then Sam came back.'] },
          { title: 'Two', text: ['Nobody here'] },
        ],
      },
    ]);
    const { project, files } = made;
    const { id } = itemTitled(project, 'Story');
    const [one, two] = await readSnapshots(project.dir, id, files.promises);
    const untouched = await files.promises.readFile(
      path.join(snapshotsFolder(project.dir, id), snapshotFile(two!.date)),
    );
    const { plan, done } = await replaced(made, replace('Sam', 'Joseph', ['Snapshots']));
    expect(plan.map(({ count }) => count)).toEqual([2]);
    expect(done).toMatchObject({ replaced: 2, left: 0, texts: [] });
    expect(await snapshotWords(project, id, one!.date)).toBe(
      'Joseph went out.\nThen Joseph came back.',
    );
    expect(
      await files.promises.readFile(
        path.join(snapshotsFolder(project.dir, id), snapshotFile(two!.date)),
      ),
    ).toEqual(untouched);
    const documents = projectDocuments(project.dir, files);
    expect(await new IndexedTexts({ project }).of(await documents.promises.text(id))).toBe(
      'Sam now',
    );
  });

  it("gives a snapshot's text with no font the project's own", async () => {
    const made = await lookInProject([
      { title: 'Story', text: ['Now'], snapshots: [{ title: 'One', text: ['Sam then'] }] },
    ]);
    const { project, files } = made;
    const { id } = itemTitled(project, 'Story');
    const [one] = await readSnapshots(project.dir, id, files.promises);
    const rtf = path.join(snapshotsFolder(project.dir, id), snapshotFile(one!.date));
    await files.writeAll([
      [rtf, textBytes('{\\rtf1\\ansi\\ansicpg1252\\uc0\nSam then}')],
      [preferencesPath(project.dir), textBytes(ARIAL_SETTINGS)],
    ]);
    await replaced(made, replace('Sam', 'Jo', ['Snapshots']));
    const runs = runsOf(decoded(await files.promises.readFile(rtf)));
    expect(runs.map(({ text }) => text).join('')).toBe('Jo then');
    expect(new Set(runs.map(({ format }) => format.font?.name))).toEqual(new Set([STORED_FONT]));
  });

  it('changes no snapshot unless asked to', async () => {
    const made = await lookInProject([
      { title: 'Story', text: ['Sam now'], snapshots: [{ title: 'One', text: ['Sam then'] }] },
    ]);
    const { plan } = await replaced(made, replace('Sam', 'Jo', ['Title', 'Text']));
    const { id } = itemTitled(made.project, 'Story');
    const [one] = await readSnapshots(made.project.dir, id, made.files.promises);
    expect(plan.map(({ count }) => count)).toEqual([1]);
    expect(await snapshotWords(made.project, id, one!.date)).toBe('Sam then');
  });

  it('writes the snapshot’s entry in Scrivener’s index anew, and every other byte as it was', async () => {
    const made = await scrivenerProject();
    const { index, bytes } = scrivenerFiles(made);
    const other = `    <Snapshot Date="2026-11-12 09:30:00 -0500">
        <Title>Later</Title>
        <Text>A test fixture, later.</Text>
    </Snapshot>
</SnapshotIndexes>`;
    const said = decoded(await made.files.promises.readFile(index));
    await made.files.writeAll([[index, textBytes(said.replace('</SnapshotIndexes>', other))]]);
    const [, indexWas] = await bytes();
    await replaced(made, replace('a test fixture', 'a sample fixture', ['Snapshots']));
    expect(await snapshotWords(made.project, SCRIVENER_ID, SCRIVENER_TAKEN)).toBe(
      'This is a sample fixture for scriv-tools.',
    );
    expect(decoded(await made.files.promises.readFile(index))).toBe(
      decoded(indexWas!).replace('a test fixture', 'a sample fixture'),
    );
  });

  it('finds what the search finds: a snapshot only where Scrivener’s index of it matches too', async () => {
    const made = await scrivenerProject();
    const { index } = scrivenerFiles(made);
    const said = decoded(await made.files.promises.readFile(index));
    await made.files.writeAll([
      [index, textBytes(said.replace('a test fixture', 'an index only'))],
    ]);
    const asked = replace('fixture', 'sample', ['Snapshots']);
    const documents = projectDocuments(made.project.dir, made.files).promises;
    const lookIn = { parts: [], customIds: [], snapshots: true };
    expect(await searchProject(made.project, documents, asked.settings, { lookIn })).toEqual([]);
    expect((await replaced(made, asked)).plan).toEqual([]);
  });

  it('gives the replaced words the snapshot’s own formatting, never the item’s plain look', async () => {
    const made = await scrivenerProject();
    const { project, files } = made;
    const item = await projectDocuments(project.dir, files).promises.text(SCRIVENER_ID);
    expect(runsOf(item.source)).toEqual([
      {
        text: 'Now it says other things.',
        format: { font: { name: 'Helvetica', family: 'swiss', charset: 0 }, size: 13 },
      },
    ]);
    await replaced(made, replace('a test fixture', 'a sample fixture', ['Snapshots']));
    const snapshot = await snapshotText(
      project.dir,
      SCRIVENER_ID,
      { date: SCRIVENER_TAKEN },
      files.promises,
    );
    expect(runsOf(snapshot)).toContainEqual({
      text: 'This is a sample fixture for scriv-tools.',
      format: expect.objectContaining({
        font: expect.objectContaining({ name: 'Arial-BoldItalicMT' }),
        size: 14.7,
        bold: true,
        italic: true,
      }),
    });
  });

  it('reads each snapshot’s RTF once, from its search through its replace', async () => {
    const made = await scrivenerProject();
    const { project, files } = made;
    const { rtf } = scrivenerFiles(made);
    const held = await heldSnapshotText(project.dir, SCRIVENER_ID, SCRIVENER_TAKEN, files.promises);
    const reads = vi.spyOn(files.promises, 'readFile');
    const asked = replace('a test fixture', 'a sample fixture', ['Snapshots']);
    const plan = await planReplace(project, projectDocuments(project.dir, files).promises, asked);
    const done = await makeReplace(project, projectDocuments(project.dir, files).promises, plan);
    expect(reads.mock.calls.filter(([file]) => file === rtf)).toHaveLength(1);
    expect(done).toMatchObject({ replaced: 1, left: 0 });
    expect(plan[0]!.snapshots![0]!.held).toEqual(held);
  });

  it('leaves its plan as it was, so a second replace from it makes the same change', async () => {
    const made = await scrivenerProject();
    const { project, files } = made;
    const asked = replace('a test fixture', 'a sample fixture', ['Snapshots']);
    const plan = await planReplace(project, projectDocuments(project.dir, files).promises, asked);
    const first = await makeReplace(project, projectDocuments(project.dir, files).promises, plan);
    const second = await makeReplace(project, projectDocuments(project.dir, files).promises, plan);
    expect(second).toEqual(first);
    expect(first).toMatchObject({ replaced: 1, left: 0 });
  });

  it('puts a snapshot back byte for byte from what it held before', async () => {
    const made = await scrivenerProject();
    const { bytes } = scrivenerFiles(made);
    const was = await bytes();
    const held = await heldSnapshotText(
      made.project.dir,
      SCRIVENER_ID,
      SCRIVENER_TAKEN,
      made.files.promises,
    );
    await replaced(made, replace('a test fixture', 'a sample fixture', ['Snapshots']));
    expect(await bytes()).not.toEqual(was);
    await saveProject(made.project, {
      documents: new Map([[SCRIVENER_ID, { snapshots: [held] }]]),
    });
    expect(await bytes()).toEqual(was);
  });

  it('writes no file of a snapshot saved as its files already hold it', async () => {
    const made = await scrivenerProject();
    const held = await heldSnapshotText(
      made.project.dir,
      SCRIVENER_ID,
      SCRIVENER_TAKEN,
      made.files.promises,
    );
    made.files.takeChanges();
    await saveProject(made.project, {
      documents: new Map([[SCRIVENER_ID, { snapshots: [held] }]]),
    });
    const { rtf, index } = scrivenerFiles(made);
    const { written } = made.files.takeChanges();
    expect(written.has(rtf)).toBe(false);
    expect(written.has(index)).toBe(false);
  });

  it('writes no snapshot when one of them is no longer there, so none is half changed', async () => {
    const made = await scrivenerProject();
    const held = await heldSnapshotText(
      made.project.dir,
      SCRIVENER_ID,
      SCRIVENER_TAKEN,
      made.files.promises,
    );
    made.files.takeChanges();
    const gone = { ...held, date: '2026-11-12 09:30:00 -0500' };
    const snapshots = [{ ...held, rtf: '{\\rtf1 changed}' }, gone];
    await expect(
      saveProject(made.project, { documents: new Map([[SCRIVENER_ID, { snapshots }]]) }),
    ).rejects.toThrow(NotFoundError);
    expect(made.files.takeChanges()).toEqual({ written: new Map(), removed: new Set() });
  });

  it('keeps a snapshot that Scrivener’s index has no entry for without one, and puts it back', async () => {
    const made = await scrivenerProject();
    const { index, bytes } = scrivenerFiles(made);
    const empty = '<SnapshotIndexes Version="1.0" BinderUUID="x"/>';
    await made.files.writeAll([[index, textBytes(empty)]]);
    const was = await bytes();
    const held = await heldSnapshotText(
      made.project.dir,
      SCRIVENER_ID,
      SCRIVENER_TAKEN,
      made.files.promises,
    );
    await replaced(made, replace('a test fixture', 'a sample fixture', ['Snapshots']));
    expect(decoded(await made.files.promises.readFile(index))).toBe(empty);
    expect(await snapshotWords(made.project, SCRIVENER_ID, SCRIVENER_TAKEN)).toContain('sample');
    await saveProject(made.project, {
      documents: new Map([[SCRIVENER_ID, { snapshots: [held] }]]),
    });
    expect(await bytes()).toEqual(was);
  });

  it('puts a snapshot back after Scrivener’s index of it went, and makes no index', async () => {
    const made = await scrivenerProject();
    const { rtf, index } = scrivenerFiles(made);
    const rtfWas = (await made.files.promises.readFile(rtf)).slice();
    const held = await heldSnapshotText(
      made.project.dir,
      SCRIVENER_ID,
      SCRIVENER_TAKEN,
      made.files.promises,
    );
    await replaced(made, replace('a test fixture', 'a sample fixture', ['Snapshots']));
    await made.files.writeAll([[index, undefined]]);
    await saveProject(made.project, {
      documents: new Map([[SCRIVENER_ID, { snapshots: [held] }]]),
    });
    expect(await made.files.promises.readFile(rtf)).toEqual(rtfWas);
    expect(await isThere(made.files.promises, index)).toBe(false);
  });

  it('leaves a snapshot whose every match a typed edit would stop at, and counts what it left', async () => {
    const linked = [
      { text: 'go Sa' },
      { text: 'm there', link: { kind: 'address' as const, address: 'https://x.test/' } },
    ];
    const made = await lookInProject([
      { title: 'Edges', text: ['now'], snapshots: [{ title: 'One', text: [linked] }] },
    ]);
    const { id } = itemTitled(made.project, 'Edges');
    const [one] = await readSnapshots(made.project.dir, id, made.files.promises);
    const file = path.join(snapshotsFolder(made.project.dir, id), snapshotFile(one!.date));
    const was = (await made.files.promises.readFile(file)).slice();
    const { plan, done } = await replaced(made, replace('Sam', 'Jo', ['Snapshots']));
    expect(plan.map(({ count }) => count)).toEqual([1]);
    expect(done).toMatchObject({ replaced: 0, left: 1, changes: new Map() });
    expect(await made.files.promises.readFile(file)).toEqual(was);
  });
});
