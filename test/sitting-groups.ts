/**
 * Part D of the sitting: the compile groups and the contents filters that Scrivener 3.5.2
 * compiled, each with what its window showed.
 */
import type { CompileGroup } from '../src/compile/compile-group.ts';
import type { ContentFilter } from '../src/compile/compile-xml.ts';
import type { MemoryFiles } from '../src/project/memory-files.ts';
import { readModel } from '../src/project/model.ts';
import { openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { collectionId, contentOf, groupsFiles, itemId } from './sitting-parts.ts';

/** Noon in New York on the day that Scrivener compiled the searches that count back from now there. */
const NOW = new Date('2026-12-27T12:00:00-05:00');

/** A compile of part D: the step whose settings it keeps, and what the window showed for it. */
export interface GroupsCase {
  file: string;
  saved?: string;
  group?: (project: Project) => CompileGroup;
  filter?: (project: Project) => Partial<ContentFilter>;
  scope?: string;
  treatAsComplete?: boolean;
  selection?: readonly string[];
}

const collection =
  (title: string) =>
  (project: Project): CompileGroup => ({
    kind: 'collection',
    id: collectionId(project, title),
  });
const found = (id: string) => (): Partial<ContentFilter> => ({
  state: 'On',
  type: 'Collection',
  collectionId: id,
});
const custom = (metadataFilterId: string, metadataId: string) => (): Partial<ContentFilter> => ({
  state: 'On',
  type: 'Custom',
  metadataFilterId,
  metadataId,
});
/** The filter on No Label, or on No Status. */
const none = (type: 'Label' | 'Status') => (): Partial<ContentFilter> => ({
  state: 'On',
  type,
  label: '-1',
  status: '-1',
});
/** The filter turned off. */
export const off = (): Partial<ContentFilter> => ({ state: 'Off' });

/** The compiles of part D. */
export const GROUPS: readonly GroupsCase[] = [
  { file: '01-collection-loose', group: collection('Picks'), filter: off },
  { file: '02-collection-loose-draft', group: collection('Twice'), filter: off },
  { file: '03-search-group', group: collection('Picked Search'), filter: off },
  {
    file: '03b-search-group-complete',
    group: collection('Picked Search'),
    filter: off,
    treatAsComplete: true,
  },
  {
    file: '04-selection-outside',
    group: (project) => ({
      kind: 'selection',
      ids: [itemId(project, 'Red Draft'), itemId(project, 'Outside Note')],
    }),
    filter: off,
  },
  { file: '06-no-label', filter: none('Label') },
  { file: '06b-no-status', filter: none('Status') },
  {
    file: '07-filter-selection',
    saved: '07-filter-selection',
    selection: ['Group Folder', 'Red Draft'],
  },
  { file: '08-filter-search', filter: found('71528385-414F-8363-B446-C324C2C8DC52') },
  { file: '09-ready-untouched', saved: '09-ready-untouched' },
  { file: '10-ready-yes', filter: custom('ready', 'Yes') },
  { file: '10b-ready-no', filter: custom('ready', 'No') },
  { file: '10c-checked-yes', filter: custom('checked', 'Yes') },
  { file: '10d-checked-no', filter: custom('checked', 'No') },
  { file: '11b-no-label-after', saved: '11-label-gone', filter: none('Label') },
  { file: '12-duplicates', filter: found('EAC77B6E-8057-4963-A37A-7D3CCDE24F9B') },
  { file: '12b-changed', filter: found('F99D1D4D-5A7B-8245-8765-AE3B6A70E2E9') },
  { file: '12c-made', filter: found('81D2E021-68F5-8092-A09B-626E5ECD55E7'), scope: 'All' },
  { file: '12f-quote', filter: found('62E0F466-D753-80E2-88BB-2632452A6228') },
  { file: '13-search-all-words', filter: found('33A324C7-F2C7-4484-BF78-0FB4C06B0F8F') },
  { file: '13b-search-exact-phrase', filter: found('475AC4AA-3E70-8C5F-9CC3-6199119E1B40') },
  { file: '13c-search-whole-word', filter: found('A4F612AF-6760-44F2-9B47-9115A3F5D64F') },
  { file: '13d-search-regex', filter: found('FBBD83F0-A91D-4A73-A79D-26AF65BB2D3F'), scope: 'All' },
  {
    file: '13e-search-included',
    filter: found('042BEEAC-69AD-464E-A378-7DA14CE8E7DB'),
    scope: 'All',
  },
  {
    file: '13g-scope-excluded',
    filter: found('71528385-414F-8363-B446-C324C2C8DC52'),
    scope: 'Excluded',
  },
  { file: '14-list-none', saved: '14-list-none' },
  { file: '15-locked-back-mmd', saved: '15-locked-back' },
];

/** The compiles that Scrivener refused, since they had no document. */
export const REFUSED: readonly (GroupsCase & { next: string })[] = [
  {
    file: '05-empty-group',
    group: collection('Nothing'),
    filter: off,
    next: 'The compile group has no document to compile.',
  },
  { file: '11-label-gone', saved: '11-label-gone', next: 'The filter leaves no document' },
  { file: '11c-status-gone', saved: '11c-status-gone', next: 'The filter leaves no document' },
  {
    file: '12e-dot',
    filter: found('911747FE-780D-87C5-B4A6-626A513B9FAD'),
    scope: 'All',
    next: 'The filter leaves no document',
  },
  {
    file: '12g-line',
    filter: found('D502B017-7BCA-8550-946E-DEE0AEF33716'),
    next: 'The filter leaves no document',
  },
  {
    file: '13f-search-excluded',
    filter: found('1A2C23CB-F9CA-4170-AB14-DA6240F35628'),
    scope: 'All',
    next: 'The filter leaves no document',
  },
];

/**
 * The model and the options of a compile of part D.
 *
 * @param given - The compile.
 * @param takeOut - Changes the files of the project first.
 */
export async function groupsCompile(
  given: GroupsCase,
  takeOut?: (files: MemoryFiles) => Promise<void>,
) {
  const { dir, files } = await groupsFiles(given.saved);
  await takeOut?.(files);
  const project = await openInMemory(dir, files);
  const content = contentOf(project);
  delete content.group;
  content.filter = { ...content.filter, ...given.filter?.(project) };
  content.scope = given.scope ?? content.scope;
  content.treatAsComplete = given.treatAsComplete ?? content.treatAsComplete;
  return {
    model: await readModel(project, 'Sitting Groups'),
    options: {
      now: NOW,
      group: given.group?.(project),
      selection: given.selection?.map((title) => itemId(project, title)),
      onWarning: () => {},
      onLeftAsWritten: () => {},
    },
  };
}
