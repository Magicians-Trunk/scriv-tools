/** Scrivener's Contents tab: what the compile takes. */
import { A_RULE, IN_A_MENU, noEffect, NOT_PROVEN, written } from '../setting-entry.ts';
import type { PaneEntries } from '../setting-entry.ts';

/** Where a compile stops on a search or goes by its own choice, as a group or as a filter. */
const SEARCH_LIMIT =
  'It stops on a search of the binder selection only, since the project keeps no list of the documents that it looked through. It stops on words and a date in one Any Word search, and on Find Duplicates with Title in Look in, since no sample shows them. Find Duplicates leaves out the documents with no text, which is not proven.';

/** Where the files hold what this pane sets. */
const CONTENT = 'CompileSettings/ProjectSettings/Content';
const MATTER = 'CompileSettings/FormatSettings/Format/FrontAndBackMatter';

export const contents = {
  'group-draft': {
    name: 'Compile group: Draft folder',
    pane: 'Contents tab',
    state: written('basic'),
    labels: ['Compile:'],
  },
  'group-container': {
    name: 'Compile group: a container in the Draft',
    pane: 'Contents tab',
    state: written('sitting-groups-folder'),
    labels: ['Compile:'],
  },
  'group-selection': {
    name: 'Compile group: Current Selection',
    pane: 'Contents tab',
    state: written('sitting-groups-selection'),
    labels: ['Compile:'],
  },
  'group-collection': {
    name: 'Compile group: a collection',
    pane: 'Contents tab',
    state: written('sitting-groups-collection'),
    labels: ['Compile:'],
  },
  'group-search': {
    name: 'Compile group: Search Results or a saved search',
    pane: 'Contents tab',
    state: written('03b-search-group-complete', SEARCH_LIMIT),
    labels: ['Compile:'],
  },
  'group-kept': {
    name: 'The compile group that the project keeps',
    pane: 'Contents tab',
    at: [`${CONTENT}/CompileGroup`, `${CONTENT}/CompileGroup@Type`],
    state: noEffect(
      'The compile takes the group that it is given. The command line gives it the kept group where the command names none.',
    ),
    hasField: true,
    labels: ['Compile:'],
  },
  'complete-manuscript': {
    name: 'Treat compile group as complete manuscript',
    pane: 'Contents tab',
    at: [`${CONTENT}@TreatAsComplete`],
    state: written('sitting-groups-folder-complete'),
    labels: ['Treat compile group as complete manuscript'],
  },
  'containing-group': {
    name: 'Include text of containing group',
    pane: 'Contents tab',
    at: [`${CONTENT}@IncludeGroupText`],
    state: written('sitting-groups-folder-complete-container'),
    labels: ['Include text of containing group'],
  },
  subdocuments: {
    name: 'Include subdocuments',
    pane: 'Contents tab',
    at: [`${CONTENT}@IncludeSelectionDescendants`],
    state: written('sitting-groups-selection-subdocuments'),
    labels: ['Include subdocuments'],
  },
  'include-in-compile': {
    name: 'Include column (Include in Compile)',
    pane: 'Contents tab',
    state: written(NOT_PROVEN),
    noLabel: 'The window shows it as the Include column of the contents list, with no label.',
  },
  'scope-included': {
    name: 'Documents to include: Included Documents',
    pane: 'Contents tab',
    at: [`${CONTENT}@Scope`],
    state: written('basic'),
    noLabel: IN_A_MENU,
  },
  'scope-excluded': {
    name: 'Documents to include: Excluded Documents',
    pane: 'Contents tab',
    at: [`${CONTENT}@Scope`],
    state: written('13g-scope-excluded'),
    noLabel: IN_A_MENU,
  },
  'scope-all': {
    name: 'Documents to include: All',
    pane: 'Contents tab',
    at: [`${CONTENT}@Scope`],
    state: written('13d-search-regex'),
    noLabel: IN_A_MENU,
  },
  filter: {
    name: 'Apply filter',
    pane: 'Contents tab, Filter',
    at: [`${CONTENT}/Filter@State`],
    state: written('sitting-groups'),
    labels: ['Apply filter:'],
  },
  'filter-exclude': {
    name: 'Filter: Include or Exclude',
    pane: 'Contents tab, Filter',
    at: [`${CONTENT}/Filter@Exclude`],
    state: written('sitting-groups'),
    labels: ['Apply filter:'],
  },
  'filter-label': {
    name: 'Filter: Documents with Label',
    pane: 'Contents tab, Filter',
    at: [`${CONTENT}/Filter@Type`, `${CONTENT}/Filter/Label`],
    state: written('outstanding'),
    labels: ['Apply filter:'],
  },
  'filter-no-label': {
    name: 'Filter: No Label',
    pane: 'Contents tab, Filter',
    at: [`${CONTENT}/Filter/Label`],
    state: written('06-no-label'),
    labels: ['Apply filter:'],
  },
  'filter-status': {
    name: 'Filter: Documents with Status',
    pane: 'Contents tab, Filter',
    at: [`${CONTENT}/Filter@Type`, `${CONTENT}/Filter/Status`],
    state: written(NOT_PROVEN),
    labels: ['Apply filter:'],
  },
  'filter-no-status': {
    name: 'Filter: No Status',
    pane: 'Contents tab, Filter',
    at: [`${CONTENT}/Filter/Status`],
    state: written('06b-no-status'),
    labels: ['Apply filter:'],
  },
  'filter-collection': {
    name: 'Filter: Documents in Collection',
    pane: 'Contents tab, Filter',
    at: [`${CONTENT}/Filter@Type`, `${CONTENT}/Filter/CollectionID`],
    state: written('sitting-groups'),
    labels: ['Apply filter:'],
  },
  'filter-search': {
    name: 'Filter: Search Results or a saved search',
    pane: 'Contents tab, Filter',
    at: [`${CONTENT}/Filter/CollectionID`],
    state: written('08-filter-search', SEARCH_LIMIT),
    labels: ['Apply filter:'],
  },
  'filter-selection': {
    name: 'Filter: Documents in Current Selection',
    pane: 'Contents tab, Filter',
    at: [`${CONTENT}/Filter@Type`],
    state: written(
      '07-filter-selection',
      'It stops where it has no selection of the binder to go by.',
    ),
    labels: ['Apply filter:'],
  },
  'filter-list': {
    name: 'Filter: custom metadata, List field',
    pane: 'Contents tab, Filter',
    at: [`${CONTENT}/Filter@MetaDataFilterID`, `${CONTENT}/Filter/MetaDataID`],
    state: written('14-list-none'),
    labels: ['Apply filter:'],
  },
  'filter-checkbox': {
    name: 'Filter: custom metadata, Checkbox field',
    pane: 'Contents tab, Filter',
    at: [`${CONTENT}/Filter@MetaDataFilterID`, `${CONTENT}/Filter/MetaDataID`],
    state: written('10-ready-yes'),
    labels: ['Apply filter:'],
  },
  'front-matter': {
    name: 'Add front matter',
    pane: 'Contents tab, Front & Back Matter',
    at: [`${MATTER}/DefaultFrontMatter`, `${MATTER}/DefaultFrontMatter@Add`],
    state: written(
      'sitting-groups',
      'Where the filter leaves no document, the front matter compiles alone. That is not proven: no sample shows it.',
    ),
    labels: ['Add front matter:'],
  },
  'back-matter': {
    name: 'Add back matter',
    pane: 'Contents tab, Front & Back Matter',
    at: [`${MATTER}/DefaultBackMatter`, `${MATTER}/DefaultBackMatter@Add`],
    state: written(NOT_PROVEN),
    labels: ['Add back matter:'],
  },
  'lock-front-matter': {
    name: 'Lock front matter settings to current file format',
    pane: 'Contents tab, Front & Back Matter',
    at: [
      `${MATTER}/PerFileTypeSettings/*/Front`,
      `${MATTER}/PerFileTypeSettings/*/Front@Add`,
      `${MATTER}/PerFileTypeSettings/*/Front@Lock`,
    ],
    state: written(NOT_PROVEN),
    noLabel: 'The window shows it as a lock button beside the front matter, with no label.',
  },
  'lock-back-matter': {
    name: 'Lock back matter settings to current file format',
    pane: 'Contents tab, Front & Back Matter',
    at: [
      `${MATTER}/PerFileTypeSettings/*/Back`,
      `${MATTER}/PerFileTypeSettings/*/Back@Add`,
      `${MATTER}/PerFileTypeSettings/*/Back@Lock`,
    ],
    state: written('15-locked-back-mmd'),
    noLabel: 'The window shows it as a lock button beside the back matter, with no label.',
  },
  'lock-marks': {
    name: 'State of the lock button',
    pane: 'Contents tab, Front & Back Matter',
    at: [`${MATTER}/DefaultFrontMatter@Lock`, `${MATTER}/DefaultBackMatter@Lock`],
    state: noEffect(
      'It is the state of the lock button for the folders of every file type, which no file type has to itself.',
    ),
    noLabel: 'The window shows it as a lock button, with no label.',
  },
  'matter-of-group': {
    name: 'Matter folder that follows the compile group',
    pane: 'Contents tab, Front & Back Matter',
    state: written(NOT_PROVEN),
    noField: 'The names of the folders decide it.',
    noLabel: A_RULE,
  },
} satisfies PaneEntries;
