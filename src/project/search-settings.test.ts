import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { EditError, NotFoundError } from '../edit/edit-pieces.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { parseXml } from '../xml/xml.ts';
import { scrivxFile, writeScrivx } from './scrivx.ts';
import type { Collection, Scrivx } from './scrivx.ts';
import {
  EVERYTHING,
  forgetSearch,
  keepSearch,
  lastSearch,
  lookInOf,
  lookInSettings,
  plainSearch,
  SAVED_SEARCH,
  savedSearches,
  SEARCH_RESULTS,
} from './search-settings.ts';

const FIXTURES = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures');

/** A project file Scrivener wrote, whose Search Results keep a search. */
const scrivener = () =>
  readBack(
    fs.readFileSync(path.join(FIXTURES, 'check-editor.scriv', 'check-editor.scrivx'), 'utf8'),
  ).project;

/** A project file's text read back, and what the read found that the model does not know. */
function readBack(text: string) {
  const unknown = newUnread();
  const project = scrivxFile.read(parseXml(text, 'ScrivenerProject')!, unknown);
  return { project, unknown: [...unknown.unknown] };
}

/** A saved search with every setting the model reads. */
const everySetting: Collection = {
  type: SAVED_SEARCH,
  id: 'D2C6A0F4-0E57-4B5B-9F7E-3D0B3F0A1C11',
  color: [0.8, 0.9, 1],
  title: 'Ada in the draft',
  searchSettings: {
    operator: 'WholeWord',
    type: 'Text',
    customIds: 'C1,C2',
    scope: 'Draft',
    excludeTrash: true,
    excludeTemplates: true,
    compileSetting: 'Include',
    caseSensitive: true,
    ignoreDiacritics: false,
    invert: true,
    findDuplicates: false,
    search: 'Ada & "Lovelace"',
  },
};

/** The opening tag of each search in a project file's text. */
const elements = (text: string) => text.match(/<SearchSettings [^>]*>/g)!;

describe('the searches that Scrivener saved', () => {
  it('write back each attribute in its place', () => {
    const saved = fs.readFileSync(
      path.join(FIXTURES, 'sitting-results', 'groups', 'setup', 'sitting-2.scrivx'),
      'utf8',
    );
    expect(elements(saved)).toHaveLength(15);
    expect(elements(writeScrivx(readBack(saved).project))).toEqual(elements(saved));
  });
});

describe('the Search Results collection', () => {
  it('reads the last search as Scrivener wrote it, and writes it back as it was', () => {
    const project = scrivener();
    expect(lastSearch(project)).toEqual({
      operator: 'Any',
      type: 'All',
      caseSensitive: false,
      ignoreDiacritics: false,
      search: '"open s"',
    });
    expect(writeScrivx(project)).toContain(
      '<SearchSettings Operator="Any" Type="All" CaseSensitive="No" IgnoreDiacritics="No">"open s"</SearchSettings>',
    );
    expect(savedSearches(project)).toEqual([]);
  });

  it('gives no last search for a project whose Search Results keep none', () => {
    const project = scrivener();
    const results = project.collections.find(({ type }) => type === SEARCH_RESULTS)!;
    delete results.searchSettings;
    expect(lastSearch(project)).toBeUndefined();
  });
});

describe('a saved search collection', () => {
  it('reads and writes every setting, in the order Scrivener names them', () => {
    const project: Scrivx = { ...scrivener(), collections: [everySetting] };
    const written = writeScrivx(project);
    expect(written).toContain(
      '<SearchSettings Operator="WholeWord" Type="Text" CustomIDs="C1,C2" Scope="Draft"' +
        ' ExcludeTrash="Yes" ExcludeTemplates="Yes" CompileSetting="Include"' +
        ' CaseSensitive="Yes" IgnoreDiacritics="No" Invert="Yes" FindDuplicates="No">' +
        'Ada &amp; "Lovelace"</SearchSettings>',
    );
    const { project: read, unknown } = readBack(written);
    expect(unknown).toEqual([]);
    expect(read.collections).toEqual([everySetting]);
    expect(savedSearches(read)).toEqual([everySetting]);
    expect(writeScrivx(read)).toBe(written);
  });

  it('leaves out each setting Scrivener writes only when it is set', () => {
    const plain = { ...everySetting, searchSettings: plainSearch('Ada') };
    const written = writeScrivx({ ...scrivener(), collections: [plain] });
    expect(written).toContain(
      '<SearchSettings Operator="Any" Type="All" CaseSensitive="No" IgnoreDiacritics="No">Ada</SearchSettings>',
    );
    expect(readBack(written).project.collections).toEqual([plain]);
  });

  it('is kept after the other collections, with a new ID, its name and a colour of its own', () => {
    const project = scrivener();
    const before = project.collections.map(({ id }) => id);
    const kept = keepSearch(project, '  Ada  ', plainSearch('Ada'));
    const next = keepSearch(project, 'Lovelace', plainSearch('Lovelace'));
    expect(project.collections.map(({ id }) => id)).toEqual([...before, kept.id, next.id]);
    expect(kept).toEqual({
      type: SAVED_SEARCH,
      id: expect.stringMatching(/^[\dA-F]{8}-[\dA-F]{4}-[\dA-F]{4}-[\dA-F]{4}-[\dA-F]{12}$/),
      color: expect.any(Array),
      title: 'Ada',
      searchSettings: plainSearch('Ada'),
    });
    expect(kept.id).not.toBe(next.id);
    expect(kept.color).not.toEqual(next.color);
    for (const channel of [...kept.color, ...next.color]) {
      expect(channel).toBeGreaterThanOrEqual(0.75);
      expect(channel).toBeLessThanOrEqual(1);
    }
    expect(savedSearches(project).map(({ title }) => title)).toEqual(['Ada', 'Lovelace']);
    const { project: read } = readBack(writeScrivx(project));
    expect(savedSearches(read)).toEqual([kept, next]);
  });

  it('keeps its own copy of the settings it was given', () => {
    const settings = plainSearch('Ada');
    const kept = keepSearch(scrivener(), 'Ada', settings);
    settings.search = 'changed';
    expect(kept.searchSettings!.search).toBe('Ada');
  });

  it('needs a name, and something to find', () => {
    const project = scrivener();
    const count = project.collections.length;
    expect(() => keepSearch(project, ' ', plainSearch('Ada'))).toThrow(
      new EditError('A saved search needs a name.'),
    );
    expect(() => keepSearch(project, 'Ada', plainSearch('  '))).toThrow(
      new EditError('A saved search needs something to find.'),
    );
    expect(project.collections).toHaveLength(count);
  });

  it('is removed by its ID, and only a saved search is', () => {
    const project = scrivener();
    const before = [...project.collections];
    const kept = keepSearch(project, 'Ada', plainSearch('Ada'));
    forgetSearch(project, kept.id);
    expect(project.collections).toEqual(before);
    const results = before.find(({ type }) => type === SEARCH_RESULTS)!;
    for (const id of [results.id, kept.id]) {
      expect(() => forgetSearch(project, id)).toThrow(
        new NotFoundError('saved search', 'The project has no such saved search.'),
      );
    }
    expect(project.collections).toEqual(before);
  });
});

/** The lines Scrivener wrote for a search in Title, Text and custom fields, the IDs made up. */
const SEVERAL =
  '<SearchSettings Operator="Any" Type="Title,Text,CustomMetaData" CustomIDs="mymetaprop" CaseSensitive="No" IgnoreDiacritics="No">';
const TWO_FIELDS =
  '<SearchSettings Operator="Any" Type="Title,Text,CustomMetaData" CustomIDs="mymetaprop;sec" CaseSensitive="No" IgnoreDiacritics="No">';

/** The project's last search, read back from its file with Scrivener's line in place of its own. */
function lastWith(line: string) {
  const written = writeScrivx(scrivener()).replace(
    '<SearchSettings Operator="Any" Type="All" CaseSensitive="No" IgnoreDiacritics="No">',
    line,
  );
  const { project, unknown } = readBack(written);
  expect(unknown).toEqual([]);
  return lastSearch(project)!;
}

describe('several Search In choices', () => {
  it('reads them from the comma list of Type and the semicolon list of CustomIDs', () => {
    expect(lookInOf(lastWith(SEVERAL))).toEqual({
      parts: ['Title', 'Text'],
      customIds: ['mymetaprop'],
      snapshots: false,
    });
    expect(lookInOf(lastWith(TWO_FIELDS))).toEqual({
      parts: ['Title', 'Text'],
      customIds: ['mymetaprop', 'sec'],
      snapshots: false,
    });
  });

  it('writes them as Scrivener does, the parts in its order and the custom fields last', () => {
    const project = scrivener();
    const kept = (title: string, customIds: string[]) =>
      keepSearch(project, title, {
        ...plainSearch('"open s"'),
        ...lookInSettings({ parts: ['Text', 'Title'], customIds, snapshots: true }),
      });
    kept('One field', ['mymetaprop']);
    kept('Two fields', ['mymetaprop', 'sec']);
    const written = writeScrivx(project);
    expect(written).toContain(`${SEVERAL}"open s"</SearchSettings>`);
    expect(written).toContain(`${TWO_FIELDS}"open s"</SearchSettings>`);
    expect(lookInSettings({ parts: ['Notes'], customIds: [], snapshots: false })).toEqual({
      type: 'Notes',
    });
  });

  it('keeps Everything, and no snapshots, which Scrivener’s search has no choice for', () => {
    expect(lookInSettings(EVERYTHING)).toEqual({ type: 'All' });
    expect(lookInSettings({ ...EVERYTHING, snapshots: true })).toEqual({ type: 'All' });
    expect(lookInSettings({ parts: [], customIds: [], snapshots: true })).toEqual({ type: 'All' });
  });

  it('reads as everything a list with a name it does not know, or with All in it', () => {
    expect(lookInOf({ type: 'Title,Somewhere' })).toEqual(EVERYTHING);
    expect(lookInOf({ type: 'All,Title' })).toEqual(EVERYTHING);
    expect(lookInOf({ type: 'Title,CustomMetaData' })).toEqual(EVERYTHING);
  });
});
