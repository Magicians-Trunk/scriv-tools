import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { filtered } from '../../test/compile-project.ts';
import { fixtureProject } from '../../test/fixture.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { Collection, SearchSettings } from '../project/scrivx.ts';
import { compileModel } from './compile.ts';
import type { CompileOptions } from './compile.ts';
import type { CompileWarning } from './compile-contents.ts';
import { compileOrder } from './compile-contents.ts';
import { comparedFiles, stopOnPassingContents } from './compared-files.ts';
import { uncompile } from './uncompile.ts';
import type { ContentFilter } from './compile-xml.ts';
import { draftContents } from './draft-contents.ts';
import type { SettingId } from './register/setting-id.ts';
import { settingLabel } from './register/setting-stop.ts';

/** Documents with and without a label, a status and a box, and one outside the Draft folder. */
const ITEMS: ItemSpec[] = [
  { id: 'BARE', title: 'Bare', text: 'apple pie' },
  { id: 'BLUE', title: 'Blue', text: 'apple', label: '1', custom: { ready: 'Yes' } },
  { id: 'NONE', title: 'None', text: 'Pear', label: '-1', status: '-1', custom: { ready: 'No' } },
  { id: 'DONE', title: 'Done', text: 'pear tree', status: '2', include: false },
];

/** A search as Scrivener writes one that nobody changed, for `apple`. */
const APPLE: SearchSettings = {
  operator: 'Any',
  type: 'All',
  caseSensitive: false,
  ignoreDiacritics: false,
  search: 'apple',
};

const GREY: Pick<Collection, 'color'> = { color: [0.5, 0.5, 0.5] };

/** The saved search, as a project holds it. */
const saved = (searchSettings?: SearchSettings): Collection => ({
  ...GREY,
  id: 'S',
  type: 'SavedSearch',
  title: 'Found',
  ...(searchSettings ? { searchSettings } : {}),
});

/** What else a model has than the items and the filter. */
interface Held {
  search?: SearchSettings | undefined;
  defaultChecked?: boolean;
}

/** The model of a project with the items, a contents filter, a list and a search. */
async function modelOf(
  filter: ContentFilter,
  { search = APPLE, defaultChecked = false }: Held = {},
): Promise<ScrivenerModel> {
  return await readModel(
    await fixtureProject({
      items: ITEMS,
      topLevel: [{ id: 'AWAY', title: 'Away', text: 'apple' }],
      compile: (settings) => {
        filtered(filter)(settings);
        settings.projectSettings.content!.scope = 'All';
      },
      scrivx: (scrivx) => {
        scrivx.collections.push(saved(search), {
          ...GREY,
          id: 'L',
          type: 'Arbitrary',
          title: 'List',
          binderIds: ['BLUE', 'BLUE', 'GONE', 'DONE'],
        });
        scrivx.customFields.push({ id: 'bare', type: 'List', title: 'Bare' });
        scrivx.customFields.find(({ id }) => id === 'ready')!.defaultChecked = defaultChecked;
      },
    }),
  );
}

/** A filter that keeps the documents that it matches. */
const include = (held: Partial<ContentFilter>): ContentFilter => ({
  state: 'On',
  exclude: false,
  type: 'Label',
  ...held,
});

const onBox = (metadataId?: string) =>
  include({ type: 'Custom', metadataFilterId: 'ready', ...(metadataId ? { metadataId } : {}) });
const ON_SEARCH = include({ type: 'Collection', collectionId: 'S' });
const ON_SELECTION = include({ type: 'CurrentSelection' });

/** The IDs of what a compile writes, which the list of the Contents tab gives too. */
async function taken(model: ScrivenerModel, options: CompileOptions = {}) {
  const ids = (await compileOrder(model, options.group, options)).map(({ id }) => id);
  const { documents } = await draftContents(model, options.group, options);
  const listed = documents.filter(({ leftOut }) => leftOut === undefined).map(({ id }) => id);
  expect(listed.toSorted()).toEqual(ids.toSorted());
  return ids;
}

/** What a compile with a filter warns of. */
async function heard(filter: ContentFilter, options: CompileOptions = {}) {
  const warnings: CompileWarning[] = [];
  const onWarning = (warning: CompileWarning) => void warnings.push(warning);
  await compileModel(await modelOf(filter), { ...options, onWarning });
  return warnings.map(({ message }) => message);
}

describe('a contents filter', () => {
  it.each<[string, ContentFilter, Held, string[]]>([
    ['No Label', include({ label: '-1' }), {}, ['BARE', 'NONE', 'DONE']],
    ['No Status', include({ type: 'Status', status: '-1' }), {}, ['BARE', 'BLUE', 'NONE']],
    ['a ticked box', onBox('Yes'), {}, ['BLUE']],
    ['a box, with no value saved, as ticked', onBox(), {}, ['BLUE']],
    ['a box with no tick', onBox('No'), {}, ['BARE', 'NONE', 'DONE']],
    ['a box ticked by default', onBox('Yes'), { defaultChecked: true }, ['BARE', 'BLUE', 'DONE']],
    ['no tick, ticked by default', onBox('No'), { defaultChecked: true }, ['NONE']],
    ['a list', include({ type: 'Collection', collectionId: 'L' }), {}, ['BLUE', 'DONE']],
    ['a saved search', ON_SEARCH, {}, ['BARE', 'BLUE']],
  ])('keeps the documents that match %s, and Exclude the others', async (_name, on, held, ids) => {
    const model = await modelOf(on, held);
    expect(await taken(model)).toEqual(ids);
    const { filter, ...settings } = model.settings;
    const { keep: _keep, ...exclude } = filter!;
    const others = await taken({ ...model, settings: { ...settings, filter: exclude } });
    expect([...ids, ...others].toSorted()).toEqual(['BARE', 'BLUE', 'DONE', 'NONE']);
  });

  it.each<[string, Partial<SearchSettings>, string[]]>([
    ['any of the words', { search: 'pie tree' }, ['BARE', 'DONE']],
    ['all of the words', { operator: 'All', search: 'pie apple' }, ['BARE']],
    ['the exact phrase', { operator: 'Exact', search: 'pear tree' }, ['DONE']],
    ['whole words', { operator: 'WholeWord', search: 'pea' }, []],
    ['a regular expression', { operator: 'RegEx', search: '^ap+le$' }, ['BLUE']],
    ['the case', { caseSensitive: true, search: 'pear' }, ['DONE']],
    ['the title alone', { type: 'Title', search: 'done pear' }, ['DONE']],
    ['a custom field', { type: 'CustomMetaData', customIds: 'ready', search: 'zzz' }, []],
    ['the Draft folder', { scope: 'Draft' }, ['BARE', 'BLUE']],
    ['Included documents', { compileSetting: 'Include', search: 'pear' }, ['NONE']],
    ['Excluded documents', { compileSetting: 'Exclude', search: 'pear' }, ['DONE']],
    ['Invert Results', { invert: true }, ['NONE', 'DONE']],
    ['Find Duplicates in the text', { type: 'Text', findDuplicates: true }, ['BLUE']],
    ['a date of change alone', { search: 'mdate:<2100' }, ['BARE', 'BLUE', 'NONE', 'DONE']],
    [
      'a date of creation and a word',
      { operator: 'All', search: 'cdate:<2100 apple' },
      ['BARE', 'BLUE'],
    ],
    ['a date that no document has', { operator: 'All', search: 'mdate:>2100 apple' }, []],
  ])('runs a saved search with the options it holds: %s', async (_name, changed, ids) => {
    const model = await modelOf(ON_SEARCH, { search: { ...APPLE, ...changed } });
    expect(await taken(model)).toEqual(ids);
  });

  it.each<[string, Partial<SearchSettings> | undefined, string]>([
    ['nothing to search for', { search: ' ' }, 'nothing to search for'],
    ['an operator', { operator: 'Near' }, 'the operator "Near"'],
    ['a place', { type: 'Title,Margin' }, 'a search in "Margin"'],
    [
      'fields it does not name',
      { type: 'CustomMetaData' },
      'a search in custom fields that it does',
    ],
    [
      'a field that is gone',
      { type: 'CustomMetaData', customIds: 'ready;old' },
      'a search in the custom field "old"',
    ],
    ['the binder selection', { scope: 'Selection' }, 'a search of "Selection" only'],
    ['a compile setting', { compileSetting: 'Some' }, 'a search of "Some" documents'],
    ['a date that it must not find', { search: 'apple -mdate:0d' }, 'a date that it must not find'],
    ['a date in another form', { search: 'apple mdate:today' }, 'a date that it must not find, or'],
    ['words and a date in Any Word', { search: 'apple mdate:0d' }, 'words and a date in one Any'],
    ['a date and a word to leave out', { search: '-pie cdate:0d' }, 'words and a date in one Any'],
    ['Find Duplicates in titles', { type: 'Text,Title', findDuplicates: true }, 'Find Duplicates'],
    ['Find Duplicates in All', { findDuplicates: true }, 'Find Duplicates with Title'],
    ['a pattern that does not read', { operator: 'RegEx', search: '(' }, 'a fault'],
  ])('stops on a search with %s, by the name of its setting', async (_name, changed, why) => {
    const compiled = compileModel(await modelOf(ON_SEARCH, { search: { ...APPLE, ...changed } }));
    await expect(compiled).rejects.toThrow(
      `${settingLabel('contents/filter-search')}: the search "Found" has ${why}`,
    );
  });

  it('stops on Search Results that hold no search, and gives on what is no fault of the search', async () => {
    const model = await modelOf(ON_SEARCH);
    model.project.collections = model.project.collections.map((each) =>
      each.id === 'S' ? { ...saved(), type: 'RecentSearch' } : each,
    );
    await expect(compileModel(model)).rejects.toThrow('has nothing to search for');
    const broken = await modelOf(ON_SEARCH);
    broken.documents.promises.text = () => Promise.reject(new Error('The disk is gone.'));
    await expect(compileOrder(broken)).rejects.toThrow('The disk is gone.');
  });

  it('says that it read the clock for a search in a Date field', async () => {
    const search = { ...APPLE, type: 'CustomMetaData', customIds: 'when', search: '0d' };
    const model = await modelOf(ON_SEARCH, { search });
    model.project.customFields.push({ id: 'when', type: 'Date', title: 'When' });
    model.project.binder
      .flatMap(({ children }) => children)
      .find(({ id }) => id === 'BARE')!.metadata!.custom.when = '2026-10-31 09:00:00';
    let reads = 0;
    const now = new Date(2026, 9, 31, 12);
    const text = await compileModel(model, { now, onClockRead: () => void (reads += 1) });
    expect(reads).toBeGreaterThan(0);
    expect(text).toContain('apple pie');
    expect(text).not.toContain('Pear');
  });

  it('matches the current selection that the caller gives, without what is inside it', async () => {
    const model = await modelOf(ON_SELECTION);
    expect(await taken(model, { selection: ['NONE', 'GONE'] })).toEqual(['NONE']);
    expect(await taken(model, { selection: [] })).toEqual([]);
    expect(await compileModel(model, { selection: ['BLUE'] })).toContain('apple');
    await expect(compileModel(model)).rejects.toThrow(
      `${settingLabel('contents/filter-selection')}: a contents filter on the current selection, and this compile has no selection to go by. Choose another filter`,
    );
  });

  it.each<[string, Partial<ContentFilter>, string]>([
    ['a label', { label: '9' }, 'label'],
    ['a status', { type: 'Status', status: '9' }, 'status'],
    ['a collection', { type: 'Collection', collectionId: 'X' }, 'collection'],
    ['a field', { type: 'Custom', metadataFilterId: 'x', metadataId: '1' }, 'custom field'],
    [
      'an option',
      { type: 'Custom', metadataFilterId: 'place', metadataId: '9' },
      'option of the field',
    ],
    [
      'an option of a field with none',
      { type: 'Custom', metadataFilterId: 'bare', metadataId: '9' },
      'option of the field',
    ],
  ])('matches no document on %s that is gone, and warns of it', async (_name, held, what) => {
    const said = await heard({ ...include(held), exclude: true });
    expect(said).toEqual([
      expect.stringContaining(`The project no longer has the ${what} that the filter goes by.`),
      expect.stringContaining('The filter matches no document in the compile group'),
    ]);
    expect(await taken(await modelOf(include(held)))).toEqual([]);
  });

  it('stops on a box filter whose value no sample settles', async () => {
    const label = settingLabel('contents/filter-checkbox');
    await expect(modelOf(include({ type: 'Custom', metadataFilterId: 'old' }))).rejects.toThrow(
      `${settingLabel('contents/filter-list')}: a contents filter on the field "old"`,
    );
    await expect(compileModel(await modelOf(onBox('1')))).rejects.toThrow(
      `${label}: a contents filter with the value "1"`,
    );
  });

  it.each<[SettingId, ContentFilter, Held, string]>([
    ['contents/filter-no-label', include({ label: '-1' }), {}, 'BLUE'],
    ['contents/filter-no-status', include({ type: 'Status', status: '-1' }), {}, 'DONE'],
    ['contents/filter-label', include({ label: '1' }), {}, 'BARE'],
    ['contents/filter-status', include({ type: 'Status', status: '2' }), {}, 'BARE'],
    ['contents/filter-checkbox', onBox('Yes'), {}, 'BARE'],
    ['contents/filter-search', ON_SEARCH, { search: { ...APPLE, search: 'plum' } }, 'BARE'],
    ['contents/filter-collection', include({ type: 'Collection', collectionId: 'L' }), {}, 'BARE'],
  ])('names %s in the warning that it matches nothing', async (setting, filter, held, id) => {
    const said: string[] = [];
    await compileModel(await modelOf(filter, held), {
      group: { kind: 'selection', ids: [id] },
      onWarning: ({ message }) => void said.push(message),
    });
    expect(said).toEqual([
      `${settingLabel(setting)}: The filter matches no document in the compile group, so Include leaves out every document.`,
    ]);
  });

  it('warns of a filter that matches no document, by the name of its setting', async () => {
    const named = settingLabel('contents/filter-selection');
    const typed = expect.stringContaining('the type "CurrentSelection"');
    expect(await heard(ON_SELECTION, { selection: [] })).toEqual([
      typed,
      `${named}: The filter matches no document in the compile group, so Include leaves out every document.`,
    ]);
    expect(await heard({ ...ON_SELECTION, exclude: true }, { selection: ['AWAY'] })).toEqual([
      typed,
      `${named}: The filter matches no document in the compile group, so Exclude leaves out none.`,
    ]);
    expect(await heard(ON_SEARCH)).toEqual([]);
    expect(await heard(onBox('Yes'), { group: { kind: 'selection', ids: [] } })).toEqual([
      `${settingLabel('contents/group-selection')}: The compile group is empty.`,
    ]);
  });

  it('names the type of a filter that it takes as the current selection', async () => {
    const said = await heard(include({ type: 'Keywords' }), { selection: ['BLUE'] });
    expect(said).toEqual([
      `${settingLabel('contents/filter-selection')}: The project's file gives the filter the type "Keywords", and no sample shows which filter has that type. The compile took it as Documents in Current Selection.`,
    ]);
  });

  it('warns of a filter that matches only what the scope leaves out', async () => {
    const model = await modelOf(include({ type: 'Status', status: '2' }));
    model.settings.scope = 'Included';
    const said: string[] = [];
    await compileModel(model, { onWarning: ({ message }) => void said.push(message) });
    expect(said).toEqual([
      `${settingLabel('contents/filter-status')}: The filter matches only documents that “Documents to include” leaves out, so Include leaves out every document.`,
    ]);
  });

  it.each<[SettingId, ContentFilter, Held]>([
    ['contents/filter-checkbox', onBox('No'), {}],
    [
      'contents/filter-search',
      ON_SEARCH,
      { search: { ...APPLE, type: 'CustomMetaData', customIds: 'ready', search: 'No' } },
    ],
  ])('warns for %s of a box that holds neither Yes nor No', async (setting, filter, held) => {
    const model = await modelOf(filter, held);
    model.project.binder[0]!.children[0]!.metadata!.custom.ready = 'Maybe';
    const said: string[] = [];
    await compileModel(model, { onWarning: ({ message }) => void said.push(message) });
    expect(said).toEqual([
      `${settingLabel(setting)}: The Checkbox field "Ready" holds the value "Maybe", which is neither Yes nor No. The compile took it as No.`,
    ]);
  });

  it.each<[SettingId, ContentFilter, 'labelId' | 'statusId', string]>([
    ['contents/filter-no-label', include({ label: '-1' }), 'labelId', 'label'],
    ['contents/filter-no-status', include({ type: 'Status', status: '-1' }), 'statusId', 'status'],
  ])('warns for %s of a document whose own is gone', async (setting, filter, key, what) => {
    const model = await modelOf(filter);
    model.project.binder[0]!.children[0]!.metadata![key] = '77';
    const said: string[] = [];
    const text = await compileModel(model, { onWarning: ({ message }) => void said.push(message) });
    expect(said).toEqual([
      `${settingLabel(setting)}: "Bare" has the ${what} with the ID 77, which the project no longer has. The filter does not match it, and no sample shows whether Scrivener's does.`,
    ]);
    expect(text).not.toContain('apple pie');
  });
});

/** A saved search in the field When. */
const later = (search: Partial<SearchSettings>): Held => ({
  search: { ...APPLE, type: 'CustomMetaData', customIds: 'when', ...search },
});

/** The model of a project whose field When is a date. */
async function dated(held: Held): Promise<ScrivenerModel> {
  const model = await modelOf(ON_SEARCH, held);
  model.project.customFields.push({ id: 'when', type: 'Date', title: 'When' });
  return model;
}

describe('what the files of a compile are compared with', () => {
  it('stops where the filter goes by the selection, which the project keeps only as last saved', async () => {
    const model = await modelOf(ON_SELECTION);
    const uncompiling = {
      committed: model,
      project: model,
      output: 'out.md',
      read: async () => await Promise.resolve(''),
    };
    expect(() => stopOnPassingContents(model)).toThrow(
      `${settingLabel('contents/filter-selection')}: a contents filter on the current selection. The project keeps only the last selection, so nothing says which documents the files came from. Take the changes into the project by hand.`,
    );
    await expect(comparedFiles(model, 'target')).rejects.toThrow('keeps only the last selection');
    await expect(uncompile(uncompiling)).rejects.toThrow('keeps only the last selection');
  });

  it('stops where a search counts back from the time of the compile, and on no other search', async () => {
    const counted = await dated(later({ search: 'word -<7d' }));
    const clock = 'counts back from the time of the compile';
    expect(() => stopOnPassingContents(counted)).toThrow(clock);
    const changed = await dated(later({ type: 'All', operator: 'All', search: 'word mdate:0d' }));
    expect(() => stopOnPassingContents(changed)).toThrow(clock);
    const group = { kind: 'collection', id: 'S' } as const;
    const { filter: _filter, ...settings } = counted.settings;
    expect(() => stopOnPassingContents({ ...counted, settings })).not.toThrow();
    expect(() => stopOnPassingContents({ ...counted, settings }, group)).toThrow(
      settingLabel('contents/group-search'),
    );
  });

  it.each<[string, Partial<SearchSettings>]>([
    ['a year', { search: '2026' }],
    ['a pattern', { operator: 'RegEx', search: '0d' }],
    ['another field', { customIds: 'ready', search: '0d' }],
    ['a date of change', { type: 'All', search: 'mdate:2026' }],
    ['no search', {}],
  ])('goes on with %s', async (_name, search) => {
    const held = await dated(later(search));
    expect(() => stopOnPassingContents(held)).not.toThrow();
  });
});
