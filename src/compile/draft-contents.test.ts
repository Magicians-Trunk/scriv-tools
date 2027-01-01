import { describe, expect, it } from 'vite-plus/test';
import type { ItemSpec } from '../../test/binder-items.ts';
import { fixtureProject } from '../../test/fixture.ts';
import type { FixtureOptions } from '../../test/fixture.ts';
import { readModel } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { flatten } from '../project/project.ts';
import { compileModel } from './compile.ts';
import { compileOrder } from './compile-contents.ts';
import type { CompileGroup } from './compile-group.ts';
import { DRAFT_GROUP } from './compile-group.ts';
import { AS_IS_LAYOUT } from './compile-settings.ts';
import type { CompileFilter, CompileScope } from './compile-settings.ts';
import { draftContents } from './draft-contents.ts';
import type { DraftDocument, DraftContents } from './draft-contents.ts';

/** A part that holds a document that is in and one that is out, then one of each beside it. */
const ITEMS: ItemSpec[] = [
  {
    id: 'PART',
    type: 'Folder',
    title: 'Part',
    children: [
      { id: 'IN', title: 'In', text: 'in' },
      { id: 'OUT', title: 'Out', text: 'out' },
    ],
  },
  { id: 'LAST', title: 'Last', text: 'last' },
  { id: 'PLAIN', text: 'First line' },
];

/** A folder outside the Draft with two documents, as front matter. */
const FRONT: ItemSpec = {
  id: 'FM',
  type: 'Folder',
  title: 'Front Matter',
  children: [
    { id: 'COVER', title: 'Cover', text: 'cover' },
    { id: 'THANKS', title: 'Thanks', text: 'thanks' },
  ],
};

/** A Draft that starts with a document called Metadata, and whose part starts with one too. */
const WITH_METADATA: ItemSpec[] = [
  { id: 'META', title: 'Metadata', text: 'Key: value' },
  {
    id: 'PART',
    type: 'Folder',
    title: 'Part',
    children: [
      { id: 'OUT', title: 'meta-data', text: 'Other: value' },
      { id: 'IN', title: 'In', text: 'in' },
    ],
  },
  { id: 'LAST', title: 'Last', text: 'last' },
];

/** The front matter and the back matter of the format, by the IDs of their folders. */
interface Matter {
  front?: string;
  back?: string;
}

/** The model of a project whose documents OUT and THANKS have Include in Compile off. */
async function modelOf(
  { front, back }: Matter = {},
  options: Partial<FixtureOptions> = {},
): Promise<ScrivenerModel> {
  const project = await fixtureProject({
    items: ITEMS,
    ...options,
    compile: (settings) => {
      settings.formats[0]!.frontAndBackMatter = {
        defaultFront: { add: front !== undefined, folderId: front ?? '' },
        ...(back === undefined ? {} : { defaultBack: { add: true, folderId: back } }),
      };
    },
  });
  for (const { id, metadata } of flatten(project.binder)) {
    if (metadata) {
      metadata.includeInCompile = id !== 'OUT' && id !== 'THANKS';
      metadata.labelId = id === 'IN' || id === 'OUT' ? '7' : undefined;
    }
  }
  project.labelSettings.labels.push({ id: '7', name: 'Red' });
  project.statusSettings.statuses.push({ id: '1', name: 'Draft' });
  project.customFields.push({
    id: 'f',
    type: 'List',
    title: 'Field',
    listOptions: { none: 'None', options: [{ id: 'x', name: 'X' }] },
  });
  project.collections.push({
    id: 'C',
    type: 'Arbitrary',
    title: 'Some',
    color: [1, 1, 1],
    binderIds: ['LAST', 'OUT'],
  });
  project.collections.push({
    id: 'S',
    type: 'RecentSearch',
    title: 'Search Results',
    searchSettings: {
      operator: 'Any',
      type: 'Title',
      caseSensitive: false,
      ignoreDiacritics: false,
      search: 'in last',
    },
    color: [1, 1, 1],
  });
  return await readModel(project);
}

/** The model with other choices of the Contents tab. */
const chosen = (model: ScrivenerModel, changed: Partial<ScrivenerModel['settings']>) => ({
  ...model,
  settings: { ...model.settings, ...changed },
});

/** Why the compile leaves each document out, by ID, with none for one that goes in. */
const reasons = ({ documents }: DraftContents) =>
  Object.fromEntries(documents.map(({ id, leftOut }) => [id, leftOut]));

/** The IDs of the documents that go in. */
const goingIn = (documents: readonly DraftDocument[]) =>
  documents.filter(({ leftOut }) => leftOut === undefined).map(({ id }) => id);

describe('draftContents', () => {
  it('lists the documents of the Draft as the binder nests them, with their own switch', async () => {
    const { documents, stop } = await draftContents(await modelOf());
    expect(stop).toBeUndefined();
    const type = 'T-SECTION';
    expect(documents).toEqual([
      { id: 'PART', title: 'Part', depth: 0, included: true, type: 'T-HEADING' },
      { id: 'IN', title: 'In', depth: 1, included: true, type },
      { id: 'OUT', title: 'Out', depth: 1, included: false, leftOut: 'scope', type },
      { id: 'LAST', title: 'Last', depth: 0, included: true, type },
      { id: 'PLAIN', title: 'First line', depth: 0, included: true, type },
    ]);
  });

  it('gives no section type to the documents of a project that has none', async () => {
    const model = await modelOf();
    model.project.sectionTypes = {
      definitions: [],
      levels: { folders: [], containers: [], files: [] },
    };
    const { documents } = await draftContents(model);
    expect(documents).toHaveLength(5);
    expect(documents.filter((document) => 'type' in document)).toEqual([]);
  });

  it('says that the scope leaves out what has its switch on, for Excluded Documents', async () => {
    const list = await draftContents(chosen(await modelOf(), { scope: 'Excluded' }));
    expect(goingIn(list.documents)).toEqual(['OUT']);
    expect(reasons(list).LAST).toBe('scope');
  });

  it('says that the filter leaves a document out, and how many documents it matches', async () => {
    const filter: CompileFilter = { field: 'label', value: '7' };
    const model = await modelOf({ front: 'FM' }, { topLevel: [FRONT] });
    const left = await draftContents(chosen(model, { filter }));
    expect(reasons(left)).toMatchObject({ IN: 'filter', OUT: 'scope', LAST: undefined });
    expect(left.matched).toEqual({ count: 2, of: 5 });
    const kept = await draftContents(chosen(model, { filter: { ...filter, keep: true } }));
    expect(goingIn(kept.documents)).toEqual(['IN']);
    expect(kept.matched).toEqual({ count: 2, of: 5 });
    expect((await draftContents(model)).matched).toBeUndefined();
  });

  it('says that the compile group leaves a document out before any other reason', async () => {
    const list = await draftContents(await modelOf(), { kind: 'container', id: 'PART' });
    expect(reasons(list)).toEqual({
      PART: 'folder',
      IN: undefined,
      OUT: 'scope',
      LAST: 'group',
      PLAIN: 'group',
    });
  });

  it('says how many documents a matter folder outside the Draft adds, and its title', async () => {
    const options = { topLevel: [FRONT] };
    const front = await draftContents(await modelOf({ front: 'FM' }, options));
    const documents = [{ id: 'COVER', type: 'T-SECTION' }];
    expect(front.matter).toEqual([{ kind: 'front', id: 'FM', title: 'Front Matter', documents }]);
    const back = await draftContents(await modelOf({ back: 'FM' }, options));
    expect(back.matter).toEqual([{ kind: 'back', id: 'FM', title: 'Front Matter', documents }]);
    expect((await draftContents(await modelOf({}, options))).matter).toEqual([]);
  });

  it("takes the documents of a matter folder in the Draft as the Draft's own", async () => {
    const list = await draftContents(await modelOf({ front: 'PART' }));
    expect(reasons(list)).toMatchObject({ PART: undefined, IN: undefined, OUT: 'scope' });
    expect(list.matter).toEqual([]);
    const selected = await draftContents(await modelOf({ front: 'PART' }), {
      kind: 'selection',
      ids: ['LAST'],
    });
    expect(reasons(selected)).toMatchObject({ PART: 'group', IN: 'matter', PLAIN: 'group' });
  });

  it('says why the compile stops, and that no document goes in', async () => {
    const model = await modelOf();
    model.project.collections.find(({ id }) => id === 'S')!.searchSettings!.search = '';
    const list = await draftContents(model, { kind: 'collection', id: 'S' });
    expect(list.stop).toContain('the search "Search Results" has nothing to search for');
    expect(goingIn(list.documents)).toEqual([]);
    expect(reasons(list)).toMatchObject({ IN: 'stop', OUT: 'stop' });
    expect(list.matched).toBeUndefined();
    const itself = await draftContents(await modelOf({ front: 'DRAFT' }));
    expect(itself).toMatchObject({ asIs: 0, stop: expect.stringContaining('Draft folder itself') });
  });

  it('throws what is no stop of the compile', async () => {
    const gone = draftContents(await modelOf(), { kind: 'container', id: 'GONE' });
    await expect(gone).rejects.toThrow('GONE is not a container');
  });

  it('counts the documents whose section type is As-Is in the format', async () => {
    const model = await modelOf();
    expect((await draftContents(model)).asIs).toBe(0);
    const types = [...model.assignment.layouts.keys()];
    const layouts = new Map(types.map((type) => [type, AS_IS_LAYOUT]));
    const asIs = { ...model, assignment: { ...model.assignment, layouts } };
    expect((await draftContents(asIs)).asIs).toBe(5);
  });

  it('says that a first document called Metadata adds to the metadata, and is no section', async () => {
    const model = await modelOf({}, { items: WITH_METADATA });
    const list = await draftContents(model);
    expect(reasons(list)).toEqual({
      META: 'metadata',
      PART: undefined,
      OUT: 'scope',
      IN: undefined,
      LAST: undefined,
    });
    const excluded = await draftContents(chosen(model, { scope: 'Excluded' }));
    expect(reasons(excluded)).toMatchObject({ META: 'scope', OUT: 'metadata', IN: 'scope' });
    const layouts = new Map([...model.assignment.layouts.keys()].map((id) => [id, AS_IS_LAYOUT]));
    const asIs = { ...model, assignment: { ...model.assignment, layouts } };
    expect((await draftContents(asIs)).asIs).toBe(4);
  });

  it('counts no Metadata document that starts the front matter', async () => {
    const front = { ...FRONT, children: [WITH_METADATA[0]!, ...FRONT.children!] };
    const list = await draftContents(await modelOf({ front: 'FM' }, { topLevel: [front] }));
    expect(list.matter).toMatchObject([{ kind: 'front', documents: [{ id: 'COVER' }] }]);
  });

  it('writes a Metadata document that starts the compile group, and not the manuscript', async () => {
    const model = await modelOf({}, { items: WITH_METADATA });
    const group: CompileGroup = { kind: 'container', id: 'PART' };
    const all = chosen(model, { scope: 'All' });
    expect(reasons(await draftContents(all, group))).toMatchObject({
      META: 'group',
      OUT: undefined,
      IN: undefined,
    });
    expect((await compileOrder(all, group)).map(({ id }) => id)).toEqual(['OUT', 'IN']);
    expect(await compileModel(all, { group })).toContain('Other: value');
  });
});

/** Each kind of compile group, with a group that the project has. */
const GROUPS: [string, CompileGroup][] = [
  ['the Draft', DRAFT_GROUP],
  ['a folder', { kind: 'container', id: 'PART' }],
  ['a collection', { kind: 'collection', id: 'C' }],
  ['a saved search', { kind: 'collection', id: 'S' }],
  ['a selection', { kind: 'selection', ids: ['PART', 'OUT'] }],
];

/** No filter, and each kind of it. */
const FILTERS: [string, CompileFilter | undefined][] = [
  ['no filter', undefined],
  ['a label', { field: 'label', value: '7' }],
  ['a status', { field: 'status', value: '1' }],
  ['a collection', { field: 'collection', value: 'C' }],
  ['a saved search', { field: 'collection', value: 'S' }],
  ['a custom field', { field: 'custom', fieldId: 'f', value: 'x' }],
  ['No Label', { field: 'label', value: '-1' }],
  ['a box with no tick', { field: 'custom', fieldId: 'ready', value: 'No' }],
  ['the current selection', { field: 'selection' }],
];

const SCOPES: CompileScope[] = ['Included', 'Excluded', 'All'];

/** A Draft with plain documents, and one whose first document is called Metadata. */
const DRAFTS: [string, ItemSpec[]][] = [
  ['plain documents', ITEMS],
  ['a first document called Metadata', WITH_METADATA],
];

describe('the list and the compile', () => {
  const cases = DRAFTS.flatMap(([draft, items]) =>
    GROUPS.flatMap(([group, by]) =>
      FILTERS.map(([filter, on]) => [draft, group, filter, items, by, on] as const),
    ),
  );

  it.each(cases)('agree on %s, for %s with %s', async (...[, , , items, group, filter]) => {
    // Front matter would come before the Draft's own Metadata document.
    const model = await (items === ITEMS
      ? modelOf({ front: 'FM' }, { topLevel: [FRONT] })
      : modelOf({}, { items }));
    for (const scope of SCOPES) {
      for (const keep of [false, true]) {
        for (const ticked of [false, true]) {
          const settings = {
            scope,
            treatAsComplete: ticked,
            includeGroupText: ticked,
            includeSelectionDescendants: ticked,
            ...(filter === undefined ? {} : { filter: { ...filter, ...(keep ? { keep } : {}) } }),
          };
          const now = chosen(model, settings);
          const list = await draftContents(now, group, { selection: ['IN', 'LAST'] });
          const compiled = (await compileOrder(now, group, { selection: ['IN', 'LAST'] })).map(
            ({ id }) => id,
          );
          const inDraft = new Set(list.documents.map(({ id }) => id));
          expect(goingIn(list.documents).toSorted()).toEqual(
            compiled.filter((id) => inDraft.has(id)).toSorted(),
          );
          expect(list.matter.reduce((sum, { documents }) => sum + documents.length, 0)).toBe(
            compiled.filter((id) => !inDraft.has(id)).length,
          );
        }
      }
    }
  });
});
