/** The trials of the Contents tab. */
import type { Collection } from '../../src/project/scrivx.ts';
import type { PaneTrials, Setup } from '../setting-trial.ts';
import { RICH } from './rich-project.ts';

const CONTENT = 'CompileSettings/ProjectSettings/Content';
export const FILTER = `${CONTENT}/Filter`;
export const MATTER = 'CompileSettings/FormatSettings/Format/FrontAndBackMatter';

/** A filter that leaves out what it matches. */
const filter = (type: string, held: Record<string, string>): Record<string, string> => ({
  [`${FILTER}@State`]: 'On',
  [`${FILTER}@Exclude`]: 'Yes',
  [`${FILTER}@Type`]: type,
  ...Object.fromEntries(Object.entries(held).map(([name, value]) => [`${FILTER}${name}`, value])),
});

/** A filter on a custom field. */
const onField = (field: string, value: string) =>
  filter('Custom', { '@MetaDataFilterID': field, '/MetaDataID': value });

/** Two documents, the first with a value in a custom field. */
const pair = (custom: Record<string, string>): Setup => ({
  items: [
    { id: 'A', title: 'First', text: 'one', custom },
    { id: 'B', title: 'Second', text: 'two' },
  ],
});

/** A folder of matter beside the Draft folder. */
export const matter = {
  topLevel: [
    {
      id: 'FM',
      type: 'Folder',
      title: 'Matter',
      children: [{ id: 'COVER', title: 'Cover', text: 'hello' }],
    },
  ],
} satisfies Setup;

const GREY: Pick<Collection, 'color'> = { color: [0.5, 0.5, 0.5] };

/** A collection of one document, and a saved search. */
const collections = {
  scrivx: (scrivx) => {
    scrivx.collections = [
      ...scrivx.collections,
      { ...GREY, id: 'SOME', type: 'Arbitrary', title: 'Some', binderIds: ['B'] },
      {
        ...GREY,
        id: 'SEARCH',
        type: 'SavedSearch',
        title: 'Found',
        searchSettings: {
          operator: 'Any',
          type: 'Text',
          caseSensitive: false,
          ignoreDiacritics: false,
          search: 'four',
        },
      },
    ];
  },
} satisfies Setup;

const container: Setup = { options: { group: { kind: 'container', id: 'PART' } } };
const selection: Setup = { options: { group: { kind: 'selection', ids: ['PART'] } } };
const COMPLETE = { [`${CONTENT}@TreatAsComplete`]: 'Yes' };

export const contentsTrials = {
  'group-draft': { base: container, options: { group: { kind: 'draft' } } },
  'group-container': container,
  'group-selection': selection,
  'group-collection': {
    base: { ...collections, set: COMPLETE },
    options: { group: { kind: 'collection', id: 'SOME' } },
  },
  'group-search': {
    base: { ...collections, set: COMPLETE },
    options: { group: { kind: 'collection', id: 'SEARCH' } },
  },
  'group-kept': {
    set: { [`${CONTENT}/CompileGroup`]: 'PART', [`${CONTENT}/CompileGroup@Type`]: 'BinderItem' },
  },
  'complete-manuscript': {
    base: {
      ...container,
      ...matter,
      set: { [`${MATTER}/DefaultFrontMatter`]: 'FM', [`${MATTER}/DefaultFrontMatter@Add`]: 'Yes' },
    },
    set: COMPLETE,
  },
  'containing-group': { base: container, set: { [`${CONTENT}@IncludeGroupText`]: 'Yes' } },
  subdocuments: { base: selection, set: { [`${CONTENT}@IncludeSelectionDescendants`]: 'Yes' } },
  'include-in-compile': { base: { item: { include: false } }, item: { include: true } },
  'scope-included': {
    base: { set: { [`${CONTENT}@Scope`]: 'All' } },
    set: { [`${CONTENT}@Scope`]: 'Included' },
  },
  'scope-excluded': { set: { [`${CONTENT}@Scope`]: 'Excluded' } },
  'scope-all': { set: { [`${CONTENT}@Scope`]: 'All' } },
  filter: {
    base: { set: { ...filter('Label', { '/Label': '1' }), [`${FILTER}@State`]: 'Off' } },
    set: { [`${FILTER}@State`]: 'On' },
  },
  'filter-exclude': {
    base: { set: { ...filter('Label', { '/Label': '1' }), [`${FILTER}@Exclude`]: 'No' } },
    set: { [`${FILTER}@Exclude`]: 'Yes' },
  },
  'filter-label': { set: filter('Label', { '/Label': '1' }) },
  'filter-no-label': { set: filter('Label', { '/Label': '-1' }) },
  'filter-status': { set: filter('Status', { '/Status': '2' }) },
  'filter-no-status': { set: filter('Status', { '/Status': '-1' }) },
  'filter-collection': {
    base: collections,
    set: filter('Collection', { '/CollectionID': 'SOME' }),
  },
  'filter-search': { base: collections, set: filter('Collection', { '/CollectionID': 'SEARCH' }) },
  'filter-selection': { base: { options: { selection: ['PART'] } }, set: filter('Selection', {}) },
  'filter-list': { base: pair({ place: '1' }), set: onField('place', '1') },
  'filter-checkbox': { base: pair({ ready: 'Yes' }), set: onField('ready', 'Yes') },
  'front-matter': {
    base: { ...matter, set: { [`${MATTER}/DefaultFrontMatter`]: 'FM' } },
    set: { [`${MATTER}/DefaultFrontMatter@Add`]: 'Yes' },
  },
  'back-matter': {
    base: {
      ...matter,
      set: { [`${MATTER}/DefaultFrontMatter`]: '', [`${MATTER}/DefaultBackMatter`]: 'FM' },
    },
    set: { [`${MATTER}/DefaultBackMatter@Add`]: 'Yes' },
  },
  'lock-front-matter': {
    base: { ...matter, set: { [`${MATTER}/DefaultFrontMatter`]: '' } },
    set: {
      [`${MATTER}/PerFileTypeSettings/*/Front`]: 'FM',
      [`${MATTER}/PerFileTypeSettings/*/Front@Add`]: 'Yes',
      [`${MATTER}/PerFileTypeSettings/*/Front@Lock`]: 'Yes',
    },
  },
  'lock-back-matter': {
    base: { ...matter, set: { [`${MATTER}/DefaultFrontMatter`]: '' } },
    set: {
      [`${MATTER}/PerFileTypeSettings/*/Back`]: 'FM',
      [`${MATTER}/PerFileTypeSettings/*/Back@Add`]: 'Yes',
      [`${MATTER}/PerFileTypeSettings/*/Back@Lock`]: 'Yes',
    },
  },
  'lock-marks': {
    base: RICH,
    set: {
      [`${MATTER}/DefaultFrontMatter@Lock`]: 'Yes',
      [`${MATTER}/DefaultBackMatter@Lock`]: 'Yes',
    },
  },
  'matter-of-group': {
    base: {
      ...container,
      ...matter,
      set: {
        ...COMPLETE,
        [`${MATTER}/DefaultFrontMatter`]: 'FM',
        [`${MATTER}/DefaultFrontMatter@Add`]: 'Yes',
      },
    },
    topLevel: [
      {
        id: 'FM',
        type: 'Folder',
        title: 'Matter',
        children: [
          {
            id: 'OWN',
            type: 'Folder',
            title: 'Part',
            children: [{ id: 'DEAR', title: 'Dear', text: 'reader' }],
          },
        ],
      },
    ],
  },
} satisfies PaneTrials;
