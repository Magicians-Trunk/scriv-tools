import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import type { BinderItem } from '../binder/binder-item.ts';
import type { CustomField } from './scrivx.ts';
import { SCRIVENER_NAMES, swapScrivxWords } from './scrub-scrivx.ts';
import { checkWordMap } from './scrub-words.ts';
import { heldProject } from '../../test/held-fixture.ts';

const WORDS = checkWordMap({
  my: 'la',
  name: 'lore',
  is: 'ip',
  ansel: 'lorem',
  and: 'uno',
});
/** Scrivener's Blank starter, as it wrote it. */
const BLANK = path.join(import.meta.dirname, '..', '..', 'test', 'fixtures', 'blank.scriv');

/** A text item with the title, custom metadata values and children given. */
const textItem = (
  title: string | undefined,
  custom: Record<string, string>,
  children: BinderItem[] = [],
): BinderItem => ({
  id: title ?? 'untitled',
  type: 'Text',
  created: '2026-10-31 01:13:04 -0400',
  modified: '2026-10-31 01:13:04 -0400',
  ...(title !== undefined && { title }),
  metadata: { includeInCompile: false, custom },
  keywords: [],
  bookmarks: [],
  children,
});
/** A custom metadata field titled `My name`. */
const customField = (
  id: string,
  type: CustomField['type'],
  extra: Partial<CustomField> = {},
): CustomField => ({ id, type, title: 'My name', ...extra });
const COLOR = [1, 0, 0];

/** A project file's lists, each of which names `My name`, with no binder, keywords or custom fields. */
const LISTS = {
  binder: [],
  collections: [{ type: 'Binder', id: 'binder', color: COLOR, title: 'My name' }],
  sectionTypes: {
    definitions: [{ id: 'heading', name: 'My name' }],
    levels: { folders: ['heading'], containers: [], files: [] },
  },
  labelSettings: {
    title: 'My name',
    defaultId: '-1',
    labels: [
      { id: '-1', name: 'My name' },
      { id: '0', color: COLOR, name: 'Ansel' },
    ],
  },
  statusSettings: {
    title: 'My name',
    defaultId: '-1',
    statuses: [
      { id: '-1', name: 'My name' },
      { id: '0', name: 'Ansel' },
    ],
  },
  customFields: [],
};

const SEARCH = {
  operator: 'Any',
  type: 'All',
  caseSensitive: false,
  ignoreDiacritics: true,
  search: '',
};
/** A saved search of the title and text given. */
const savedSearch = (title: string, search: string) => ({
  type: 'SavedSearch',
  id: title,
  color: COLOR,
  title,
  searchSettings: { ...SEARCH, search },
});

describe('swapScrivxWords', () => {
  it("swaps binder titles, keywords, and custom metadata's titles, options and text values", () => {
    const missing = new Set<string>();
    const list = { none: 'My name', options: [{ id: 'ansel', name: 'Ansel' }] };
    const fields = [
      customField('note', 'Text'),
      customField('pick', 'List', { listOptions: list }),
      customField('done', 'Checkbox'),
      customField('when', 'Date'),
    ];
    const custom = {
      note: 'My name',
      pick: 'ansel',
      done: 'Yes',
      when: '2026-10-05 15:02:00',
    };
    const { metadata: _, ...untitled } = textItem(undefined, {});
    const scrivx = {
      ...LISTS,
      binder: [textItem('My name', custom, [textItem('Is', {}), untitled])],
      keywords: [
        {
          id: '1',
          title: 'Ansel',
          color: COLOR,
          children: [{ id: '2', title: 'and Zorvane', color: COLOR, children: [] }],
        },
      ],
      customFields: fields,
    };
    const swapped = swapScrivxWords(scrivx, WORDS, missing);
    expect(swapped.binder[0]!.title).toBe('La lore');
    expect(swapped.binder[0]!.metadata!.custom).toEqual({
      ...custom,
      note: 'La lore',
    });
    expect(swapped.binder[0]!.children.map(({ title }) => title)).toEqual(['Ip', undefined]);
    expect(swapped.binder[0]!.children[1]).toEqual(untitled);
    expect(swapped.keywords).toEqual([
      {
        id: '1',
        title: 'Lorem',
        color: COLOR,
        children: [{ id: '2', title: 'uno Zorvane', color: COLOR, children: [] }],
      },
    ]);
    expect(swapped.customFields.map(({ title }) => title)).toEqual(Array(4).fill('La lore'));
    expect(swapped.customFields[1]!.listOptions).toEqual({
      none: 'La lore',
      options: [{ id: 'ansel', name: 'Lorem' }],
    });
    expect(swapped.customFields[2]).toEqual({ ...fields[2], title: 'La lore' });
    expect([...missing]).toEqual(['zorvane']);
  });

  it("swaps collections' titles, section types', labels' and statuses' names, and bookmarks' titles", () => {
    const missing = new Set<string>();
    const search = { ...SEARCH, search: '"Ansel" my' };
    const marked = {
      ...textItem('Is', {}),
      bookmarks: [
        { binderId: 'untitled', title: 'My name' },
        { destination: 'https://example.com/ansel', title: '' },
      ],
    };
    const scrivx = {
      ...LISTS,
      binder: [marked],
      collections: [
        ...LISTS.collections,
        {
          type: 'SavedSearch',
          id: 'search',
          color: COLOR,
          title: 'Ansel',
          searchSettings: search,
        },
      ],
      projectBookmarks: [{ binderId: 'untitled', title: 'Ansel' }],
      autoComplete: [{ scope: 'Everywhere', word: 'Ansel' }],
    };
    const swapped = swapScrivxWords(scrivx, WORDS, missing);
    expect(swapped.collections).toEqual([
      { ...LISTS.collections[0], title: 'La lore' },
      {
        ...scrivx.collections[1],
        title: 'Lorem',
        searchSettings: { ...search, search: '"Lorem" la' },
      },
    ]);
    expect(swapped.sectionTypes).toEqual({
      ...LISTS.sectionTypes,
      definitions: [{ id: 'heading', name: 'La lore' }],
    });
    expect(swapped.labelSettings).toEqual({
      title: 'La lore',
      defaultId: '-1',
      labels: [
        { id: '-1', name: 'La lore' },
        { id: '0', color: COLOR, name: 'Lorem' },
      ],
    });
    expect(swapped.statusSettings).toEqual({
      title: 'La lore',
      defaultId: '-1',
      statuses: [
        { id: '-1', name: 'La lore' },
        { id: '0', name: 'Lorem' },
      ],
    });
    expect(swapped.binder[0]!.bookmarks).toEqual([
      { binderId: 'untitled', title: 'La lore' },
      { destination: 'https://example.com/ansel', title: '' },
    ]);
    expect(swapped.projectBookmarks).toEqual([{ binderId: 'untitled', title: 'Lorem' }]);
    expect(swapped.autoComplete).toEqual([{ scope: 'Everywhere', word: 'Lorem' }]);
    expect([...missing]).toEqual([]);
  });

  it('gives the words the map lacks of a saved search and an auto-complete word', () => {
    const missing = new Set<string>();
    const search = { ...SEARCH, search: 'Zorvane' };
    swapScrivxWords(
      {
        ...LISTS,
        collections: [
          {
            type: 'SavedSearch',
            id: 's',
            color: COLOR,
            title: 'My',
            searchSettings: search,
          },
        ],
        autoComplete: [{ scope: 'Everywhere', word: 'Ada' }],
      },
      WORDS,
      missing,
    );
    expect([...missing]).toEqual(['zorvane', 'ada']);
  });

  it("gives each word the map lacks of a saved search's text under the search's title", () => {
    const missing = new Set<string>();
    const searches = new Map<string, Set<string>>();
    const collections = [
      savedSearch('My', 'First Draft'),
      savedSearch('Is', 'ansel'),
      savedSearch('And', 'Ada'),
    ];
    swapScrivxWords({ ...LISTS, collections }, WORDS, missing, searches);
    expect(searches).toEqual(
      new Map([
        ['My', new Set(['first', 'draft'])],
        ['And', new Set(['ada'])],
      ]),
    );
    expect([...missing]).toEqual(['first', 'draft', 'ada']);
  });

  it('leaves a project file without keywords, bookmarks or auto-complete words without them', () => {
    const swapped = swapScrivxWords(LISTS, {}, new Set());
    expect('keywords' in swapped).toBe(false);
    expect('projectBookmarks' in swapped).toBe(false);
    expect('autoComplete' in swapped).toBe(false);
    expect('searchSettings' in swapped.collections[0]!).toBe(false);
  });
});

/** A project file's binder and lists named as Scrivener names them, from the Blank starter's. */
const BLANK_PROJECT = await heldProject(BLANK);
const OWN_LISTS = {
  ...LISTS,
  binder: BLANK_PROJECT.binder,
  collections: BLANK_PROJECT.collections,
  sectionTypes: BLANK_PROJECT.sectionTypes,
  labelSettings: BLANK_PROJECT.labelSettings,
  statusSettings: BLANK_PROJECT.statusSettings,
};
const titles = (items: readonly BinderItem[]) => items.map(({ title }) => title);
const names = (entries: readonly { name: string }[]) => entries.map(({ name }) => name);

describe("Scrivener's own names", () => {
  it("are the Blank starter's top folders, collections, section types, and label and status lists", () => {
    const { binder, collections, sectionTypes, labelSettings, statusSettings } = OWN_LISTS;
    expect(SCRIVENER_NAMES).toEqual({
      binder: Object.fromEntries(binder.map(({ type, title }) => [type, title])),
      collections: collections.map(({ title }) => title),
      sectionTypes: names(sectionTypes.definitions),
      labelTitle: labelSettings.title,
      labels: names(labelSettings.labels),
      statusTitle: statusSettings.title,
      statuses: names(statusSettings.statuses),
    });
  });

  it('are kept as written when the map lists none of their words, and never missing', () => {
    const missing = new Set<string>();
    expect(swapScrivxWords(OWN_LISTS, WORDS, missing)).toEqual(OWN_LISTS);
    expect([...missing]).toEqual([]);
  });

  it('have the words the map lists swapped, the rest kept', () => {
    const missing = new Set<string>();
    const words = checkWordMap({
      label: 'lorem',
      red: 'lor',
      draft: 'ipsum',
      sub: 'lor',
    });
    const swapped = swapScrivxWords(OWN_LISTS, words, missing);
    expect(titles(swapped.binder)).toEqual(['Ipsum', 'Research', 'Trash']);
    expect(swapped.labelSettings.title).toBe('Lorem');
    expect(names(swapped.labelSettings.labels).slice(0, 2)).toEqual(['No Lorem', 'Lor']);
    expect(names(swapped.statusSettings.statuses).slice(3, 5)).toEqual([
      'First Ipsum',
      'Revised Ipsum',
    ]);
    expect(names(swapped.sectionTypes.definitions)).toEqual(['Heading', 'Lor-Heading', 'Section']);
    expect([...missing]).toEqual([]);
  });

  it('are refused word by word where they name what Scrivener does not', () => {
    const missing = new Set<string>();
    const labels = { ...OWN_LISTS.labelSettings, title: 'Label Kinds' };
    swapScrivxWords({ ...OWN_LISTS, labelSettings: labels }, WORDS, missing);
    expect([...missing]).toEqual(['label', 'kinds']);
  });

  it('are refused as the title of an item of another kind or below the top', () => {
    const missing = new Set<string>();
    const [draft, ...rest] = OWN_LISTS.binder;
    const below = { ...draft!, children: [textItem('Draft', {}), { ...draft!, children: [] }] };
    const binder = [below, textItem('Research', {}), ...rest];
    const swapped = swapScrivxWords({ ...OWN_LISTS, binder }, WORDS, missing);
    expect(titles(swapped.binder)).toEqual(['Draft', 'Research', 'Research', 'Trash']);
    expect([...missing]).toEqual(['draft', 'research']);
  });
});
