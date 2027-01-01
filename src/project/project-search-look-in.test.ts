import { describe, expect, it } from 'vite-plus/test';
import { projectDocuments, readDocumentText } from '../document/document.ts';
import { textBytes } from './files.ts';
import { snapshotsFolder } from './item-folders.ts';
import { rangesIn, searchProject } from './project-search.ts';
import { searchQuery } from './search-query.ts';
import type { SearchSettings } from './scrivx.ts';
import { EVERYTHING, lookInOf, plainSearch } from './search-settings.ts';
import type { LookIn } from './search-settings.ts';
import { heldSnapshotText } from './snapshot-text.ts';
import { readSnapshots } from './snapshots.ts';
import {
  itemTitled,
  lookInProject,
  SCRIVENER_ID,
  SCRIVENER_TAKEN,
  withScrivenerSnapshot,
} from '../../test/look-in-project.ts';
import type { LookInProject } from '../../test/look-in-project.ts';
import * as path from 'pathe';

/** A search's settings: Scrivener's plain ones, with those given. */
const search = (text: string, also: Partial<SearchSettings> = {}): SearchSettings => ({
  ...plainSearch(text),
  ...also,
});

/** Look in, with the choices given. */
const lookIn = (also: Partial<LookIn>): LookIn => ({ ...EVERYTHING, ...also });

/** The time each search runs at, for the dates that count back from now. */
const NOW = new Date(2026, 11, 2, 12, 0, 0);

/** The titles of what a search finds. */
async function titles({ project }: LookInProject, settings: SearchSettings, looked?: LookIn) {
  const documents = projectDocuments(project.dir, project.files).promises;
  const found = await searchProject(project, documents, settings, { lookIn: looked, now: NOW });
  return found.map(({ item }) => item.title);
}

/** What a search finds in each item, by title, without the parts it holds but did not match. */
async function texts({ project }: LookInProject, settings: SearchSettings, looked: LookIn) {
  const documents = projectDocuments(project.dir, project.files).promises;
  const found = await searchProject(project, documents, settings, { lookIn: looked, now: NOW });
  return found.map(({ item, texts: held }) => [item.title, held] as const);
}

/** What a search hands on of a snapshot that it finds: its parsed text, and its files' text. */
async function readOf({ project, files }: LookInProject, id: string, date: string) {
  const held = await heldSnapshotText(project.dir, id, date, files.promises);
  return { document: readDocumentText(held.rtf), held };
}

/** Items with a value in each custom field. */
const fielded = async () =>
  await lookInProject([
    { title: 'Calm one', text: ['Plain words'], custom: { mood: 'calm and bright' } },
    { title: 'At the harbour', text: ['Plain words'], custom: { place: '1' } },
    { title: 'Finished', text: ['Plain words'], custom: { done: 'Yes' } },
    { title: 'Unfinished', text: ['Plain words'], custom: { done: 'No' } },
    { title: 'Last week', text: ['Plain words'], custom: { due: '2026-11-28 09:00:00' } },
    { title: 'Long ago', text: ['Plain words'], custom: { due: '2017-04-08 09:00:00' } },
  ]);

describe('what a search looks in, as Scrivener writes it', () => {
  it('reads everything, one part, or the custom field that CustomIDs names', () => {
    expect(lookInOf({ type: 'All' })).toEqual(EVERYTHING);
    expect(lookInOf({ type: 'Notes' })).toEqual(lookIn({ parts: ['Notes'] }));
    expect(lookInOf({ type: 'CustomMetaData', customIds: 'shortcut' })).toEqual(
      lookIn({ parts: [], customIds: ['shortcut'] }),
    );
  });

  it('reads a name it does not know, or custom fields with none named, as everything', () => {
    expect(lookInOf({ type: 'Somewhere' })).toEqual(EVERYTHING);
    expect(lookInOf({ type: 'CustomMetaData' })).toEqual(EVERYTHING);
  });
});

describe('a search that looks in several places at once', () => {
  it('looks in each part chosen, and in no other', async () => {
    const made = await lookInProject([
      { title: 'Sam', text: ['nobody'] },
      { title: 'Other', text: ['nobody'], notes: ['Sam'] },
      { title: 'Third', text: ['Sam'] },
    ]);
    expect(await titles(made, search('Sam'), lookIn({ parts: ['Title', 'Notes'] }))).toEqual([
      'Sam',
      'Other',
    ]);
  });

  it('looks in nothing when nothing is chosen', async () => {
    const made = await lookInProject([{ title: 'Sam', text: ['Sam'] }]);
    expect(await titles(made, search('Sam'), lookIn({ parts: [] }))).toEqual([]);
  });

  it('takes what the settings look in when not told', async () => {
    const made = await lookInProject([{ title: 'Sam', notes: ['Sam'] }]);
    expect(await titles(made, search('Sam', { type: 'Text' }))).toEqual([]);
    expect(await titles(made, search('Sam', { type: 'Notes' }))).toEqual(['Sam']);
  });
});

describe('a search of custom fields', () => {
  it('reads a text field as text, and a list field by its option’s name', async () => {
    const made = await fielded();
    const fields = lookIn({ parts: [], customIds: ['mood', 'place'] });
    expect(await texts(made, search('bright harbour'), fields)).toEqual([
      ['Calm one', [{ field: 'CustomMetaData', id: 'mood', text: 'calm and bright' }]],
      ['At the harbour', [{ field: 'CustomMetaData', id: 'place', text: 'Harbour' }]],
    ]);
  });

  it('finds a ticked checkbox by yes, true or 1, and one not ticked by no, false or 0', async () => {
    const made = await fielded();
    const done = lookIn({ parts: [], customIds: ['done'] });
    for (const word of ['yes', 'TRUE', '1']) {
      expect(await titles(made, search(word), done)).toEqual(['Finished']);
    }
    // An item that nobody ticked, a folder too, is not ticked, as the field ticks none by default.
    for (const word of ['no', 'False', '0']) {
      expect(await titles(made, search(word), done)).toEqual([
        'Draft',
        'Calm one',
        'At the harbour',
        'Unfinished',
        'Last week',
        'Long ago',
        'Research',
        'Trash',
      ]);
    }
    expect(await titles(made, search('e'), done)).toEqual([]);
    expect(await titles(made, search('-yes'), done)).not.toContain('Finished');
    expect(await titles(made, search('-o'), done)).toContain('Unfinished');
    expect(await texts(made, search('true'), done)).toEqual([
      ['Finished', [{ field: 'CustomMetaData', id: 'done', text: 'Yes', checked: true }]],
    ]);
  });

  it('reads a date as text, any part of it', async () => {
    const made = await fielded();
    const due = lookIn({ parts: [], customIds: ['due'] });
    expect(await titles(made, search('2017-04'), due)).toEqual(['Long ago']);
    expect(await titles(made, search('11-28'), due)).toEqual(['Last week']);
  });

  it('finds a date by a day, a year, or a time back from now, and before or after one', async () => {
    const made = await fielded();
    const due = lookIn({ parts: [], customIds: ['due'] });
    const dated = (words: string) => titles(made, search(words), due);
    expect(await dated('2017/04/08')).toEqual(['Long ago']);
    expect(await dated('2017-04-09')).toEqual([]);
    expect(await dated('7d')).toEqual(['Last week']);
    expect(await dated('>7d')).toEqual(['Last week']);
    expect(await dated('3d')).toEqual([]);
    expect(await dated('0d')).toEqual([]);
    expect(await dated('1m')).toEqual(['Last week']);
    expect(await dated('<1y')).toEqual(['Long ago']);
    expect(await dated('2y')).toEqual(['Last week']);
    expect(await dated('>2014')).toEqual(['Last week', 'Long ago']);
    expect(await dated('<2017')).toEqual(['Long ago']);
    expect(await dated('<2016')).toEqual([]);
    expect(await dated('>2017-04-09')).toEqual(['Last week']);
  });

  it('takes a date term among the words, or as the whole phrase', async () => {
    const made = await fielded();
    const due = lookIn({ parts: [], customIds: ['due'] });
    expect(await titles(made, search('7d 2017', { operator: 'All' }), due)).toEqual([]);
    expect(await titles(made, search('7d -2017'), due)).toEqual(['Last week']);
    expect(await titles(made, search('7d', { operator: 'Exact' }), due)).toEqual(['Last week']);
    expect(await titles(made, search('7d', { operator: 'RegEx' }), due)).toEqual([]);
  });

  it('looks in text and list fields for everything, but not in checkboxes and dates', async () => {
    const made = await fielded();
    expect(await titles(made, search('bright'))).toEqual(['Calm one']);
    expect(await titles(made, search('Harbour'), EVERYTHING)).toEqual(['At the harbour']);
    expect(await titles(made, search('yes 2017'), EVERYTHING)).toEqual([]);
    expect(await titles(made, search('yes 2017'), lookIn({ customIds: ['done', 'due'] }))).toEqual([
      'Finished',
      'Long ago',
    ]);
  });

  it('reads no value for an item that holds none, or one the project no longer has', async () => {
    const made = await fielded();
    itemTitled(made.project, 'Calm one').metadata!.custom.gone = 'calm';
    delete itemTitled(made.project, 'At the harbour').metadata;
    const fields = lookIn({ parts: [], customIds: ['gone', 'place'] });
    expect(await titles(made, search('calm Harbour Nowhere'), fields)).toEqual([]);
  });
});

describe('where a line of a custom field matched', () => {
  const query = searchQuery(search('true 2017 calm'), NOW);
  const field = { field: 'CustomMetaData', id: 'f' } as const;

  it('marks the whole line of a checkbox or a date found by what it means', () => {
    expect(rangesIn(query, { ...field, text: 'Yes', checked: true })('Yes')).toEqual([[0, 3]]);
    const when = new Date(2017, 3, 8);
    expect(rangesIn(query, { ...field, text: '2017-04-08', when })('2017-04-08')).toEqual([
      [0, 10],
    ]);
  });

  it('marks no part of a checkbox not found, and the matches in any other text', () => {
    expect(rangesIn(query, { ...field, text: 'No', checked: false })('No')).toEqual([]);
    const when = new Date(2020, 0, 1);
    expect(rangesIn(query, { ...field, text: 'calm 2020', when })('calm 2020')).toEqual([[0, 4]]);
    expect(rangesIn(query, { field: 'Notes', text: 'so calm' })('so calm')).toEqual([[3, 7]]);
  });
});

/** Items with snapshots: the words in one snapshot of the first, its text now without them. */
const snapped = async () =>
  await lookInProject([
    {
      title: 'First',
      text: ['Now plain'],
      snapshots: [
        { title: 'Draft one', text: ['The old harbour'] },
        { title: 'Draft two', text: ['Plain again'] },
      ],
    },
    { title: 'Second', text: ['Plain harbour now'] },
  ]);

describe('a search of snapshots', () => {
  it('never looks in them for everything, as they are a backup', async () => {
    expect(await titles(await snapped(), search('harbour'), EVERYTHING)).toEqual(['Second']);
  });

  it('finds each snapshot that matches under its item, with its title, date and what it read', async () => {
    const made = await snapped();
    const { id } = itemTitled(made.project, 'First');
    const [one] = await readSnapshots(made.project.dir, id, made.files.promises);
    const found = await texts(made, search('harbour'), lookIn({ parts: [], snapshots: true }));
    expect(found).toEqual([
      [
        'First',
        [
          {
            field: 'Snapshots',
            snapshot: { title: 'Draft one', date: expect.stringMatching(/^2026-11-\d\d /) },
            text: 'The old harbour',
            ...(await readOf(made, id, one!.date)),
          },
        ],
      ],
    ]);
  });

  it('matches each snapshot by itself, as a version of the item of its own', async () => {
    const made = await snapped();
    const both = lookIn({ parts: ['Text'], snapshots: true });
    expect(await titles(made, search('harbour plain', { operator: 'All' }), both)).toEqual([
      'Second',
    ]);
    expect(await titles(made, search('old -plain'), both)).toEqual(['First']);
  });

  it('reads Scrivener’s index of a snapshot first, and the snapshot’s own text for its lines', async () => {
    const made = await lookInProject([{ title: 'Scrivener' }]);
    await withScrivenerSnapshot(made, itemTitled(made.project, 'Scrivener'));
    const only = lookIn({ parts: [], snapshots: true });
    const searched = (words: string) => texts(made, search(words), only);
    expect(await searched('fixture')).toEqual([
      [
        'Scrivener',
        [
          {
            field: 'Snapshots',
            snapshot: { title: 'Untitled (Fixture Status)', date: SCRIVENER_TAKEN },
            text: 'This is a test fixture for scriv-tools.',
            ...(await readOf(made, SCRIVENER_ID, SCRIVENER_TAKEN)),
          },
        ],
      ],
    ]);
    const index = path.join(snapshotsFolder(made.project.dir, SCRIVENER_ID), 'snapshot.indexes');
    const said = new TextDecoder().decode(await made.files.promises.readFile(index));
    await made.files.writeAll([
      [index, textBytes(said.replace('a test fixture', 'an index only'))],
    ]);
    expect(await searched('fixture')).toEqual([]);
    expect(await searched('index only')).toEqual([]);
  });

  it('reads a snapshot’s own text where Scrivener’s index has no entry for it, or does not read', async () => {
    const made = await lookInProject([{ title: 'Scrivener' }]);
    await withScrivenerSnapshot(made, itemTitled(made.project, 'Scrivener'));
    const only = lookIn({ parts: [], snapshots: true });
    const index = path.join(snapshotsFolder(made.project.dir, SCRIVENER_ID), 'snapshot.indexes');
    await made.files.writeAll([
      [index, textBytes('<SnapshotIndexes Version="1.0" BinderUUID="x"/>')],
    ]);
    expect(await titles(made, search('fixture'), only)).toEqual(['Scrivener']);
    await made.files.writeAll([[index, textBytes('<SnapshotIndexes')]]);
    expect(await titles(made, search('fixture'), only)).toEqual(['Scrivener']);
  });

  it('reads an untitled snapshot, and finds none whose entry in Scrivener’s index has no text', async () => {
    const made = await lookInProject([{ title: 'Scrivener' }]);
    await withScrivenerSnapshot(made, itemTitled(made.project, 'Scrivener'));
    const folder = snapshotsFolder(made.project.dir, SCRIVENER_ID);
    const decoded = async (name: string) =>
      new TextDecoder().decode(await made.files.promises.readFile(path.join(folder, name)));
    const untitled = (await decoded('index.xml')).replace(
      '<Title>Untitled (Fixture Status)</Title>',
      '',
    );
    await made.files.writeAll([[path.join(folder, 'index.xml'), textBytes(untitled)]]);
    const only = lookIn({ parts: [], snapshots: true });
    const [found] = (await texts(made, search('fixture'), only))[0]![1];
    expect(found).toMatchObject({ field: 'Snapshots', snapshot: { date: SCRIVENER_TAKEN } });
    expect(found).not.toHaveProperty('snapshot.title');
    const textless = (await decoded('snapshot.indexes')).replace(/<Text>.*<\/Text>/u, '');
    await made.files.writeAll([[path.join(folder, 'snapshot.indexes'), textBytes(textless)]]);
    expect(await titles(made, search('fixture'), only)).toEqual([]);
  });

  it('finds an item by a snapshot for any words, and lists none for Invert Results', async () => {
    const made = await snapped();
    const only = lookIn({ parts: [], snapshots: true });
    expect(await titles(made, search('*'), only)).toEqual(['First']);
    const inverted = await titles(made, search('harbour', { invert: true }), only);
    expect(inverted).toContain('Second');
    expect(inverted).not.toContain('First');
  });
});
