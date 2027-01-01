/**
 * The documents that the Search Results collection or a saved search finds, as a compile group or a
 * contents filter takes them. The project keeps the search and not what it found, so the compile
 * runs it.
 */
import { EditError, isBlank } from '../edit/edit-pieces.ts';
import { flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { countsBack } from '../project/date-terms.ts';
import { searchTerms, unprovenIn } from '../project/search-query.ts';
import type { SearchWarning } from '../project/search-warnings.ts';
import type { CompileInput } from '../project/model.ts';
import type { UnsupportedError } from '../project/unsupported.ts';
import { searchProject } from '../project/project-search.ts';
import type { Collection, SearchSettings } from '../project/scrivx.ts';
import {
  CUSTOM,
  CUSTOM_IDS_SEPARATOR,
  DRAFT_SCOPE,
  lookInOf,
  SAVED_SEARCH,
  SEARCH_COMPILE_SETTINGS,
  SEARCH_FIELDS,
  SEARCH_OPERATORS,
  SEARCH_RESULTS,
  TYPE_SEPARATOR,
} from '../project/search-settings.ts';
import type { CompileOptions } from './compile.ts';
import { settingStop } from './register/setting-stop.ts';

/** What the compile takes a search for: its compile group, or its contents filter. */
export type SearchUse = 'contents/group-search' | 'contents/filter-search';

/** When a compile runs, and what hears that it read the clock. */
export type CompileClock = Pick<CompileOptions, 'now' | 'onClockRead'>;

/** A word that finds documents by the date they changed or came into being. */
const DATE_WORD = /^[mc]date:/i;

/** Whether a collection keeps a search, and not a list of items. */
export const isSearch = ({ type, searchSettings }: Collection): boolean =>
  searchSettings !== undefined || type === SEARCH_RESULTS || type === SAVED_SEARCH;

/** Whether a name is one of a list's. */
const isOneOf = (names: readonly string[], name: string) => names.includes(name);

/** What a search asks for that the compile can't run from the project's file, or nothing. */
function unrunnable(settings: SearchSettings, fields: readonly string[]): string | undefined {
  const { operator, type, customIds, scope = 'All', compileSetting } = settings;
  const names = type.split(TYPE_SEPARATOR);
  if (!isOneOf(SEARCH_OPERATORS, operator)) {
    return `the operator "${operator}", which scriv-tools does not know`;
  }
  const field = names.find((name) => !isOneOf(SEARCH_FIELDS, name));
  if (field !== undefined) {
    return `a search in "${field}", which scriv-tools does not know`;
  }
  if (names.includes(CUSTOM) && customIds === undefined) {
    return 'a search in custom fields that it does not name';
  }
  const gone = customIds?.split(CUSTOM_IDS_SEPARATOR).find((id) => !fields.includes(id));
  if (gone !== undefined) {
    return `a search in the custom field "${gone}", which the project does not have`;
  }
  if (scope !== 'All' && scope !== DRAFT_SCOPE) {
    return `a search of "${scope}" only. The project keeps no list of the documents that it looked through`;
  }
  if (!SEARCH_COMPILE_SETTINGS.has(compileSetting)) {
    return `a search of "${compileSetting}" documents, which scriv-tools does not know`;
  }
  const { wanted, unwanted } = searchTerms(settings);
  return [...wanted, ...unwanted].some((term) => DATE_WORD.test(term))
    ? 'a date that it must not find, or in a form that the date search syntax does not have. No sample shows which documents Scrivener finds'
    : unprovenIn(settings);
}

/** The stop on a search that the compile can't run. */
const searchStop = (use: SearchUse, title: string, why: string): UnsupportedError =>
  settingStop(
    use,
    `the search "${title}" has ${why}`,
    'Change the search, or choose another collection for the compile',
  );

/**
 * Whether what a search finds follows the clock: it asks for documents that changed since a time
 * back from now, such as `7d`, or looks in a Date field for one.
 */
export function followsClock(settings: SearchSettings, { customFields }: Project): boolean {
  const { customIds } = lookInOf(settings);
  const { wanted, unwanted, dates } = searchTerms(settings);
  return (
    dates.some(({ term }) => countsBack(term)) ||
    (customFields.some(({ id, type }) => type === 'Date' && customIds.includes(id)) &&
      [...wanted, ...unwanted].some(countsBack))
  );
}

/** What a search of a compile found. */
export interface Found {
  /** The binder IDs of the documents, in binder order. */
  ids: string[];
  /** Each Checkbox field that it looked in and that holds neither Yes nor No. */
  boxes: SearchWarning[];
}

/** Runs a search. */
async function run(
  input: CompileInput,
  { title, searchSettings: settings }: Collection,
  use: SearchUse,
  { now, onClockRead }: CompileClock,
): Promise<Found> {
  if (settings === undefined || isBlank(settings.search)) {
    throw searchStop(use, title, 'nothing to search for');
  }
  const fields = input.project.customFields.map(({ id }) => id);
  const why = unrunnable(settings, fields);
  if (why !== undefined) {
    throw searchStop(use, title, why);
  }
  if (followsClock(settings, input.project)) {
    onClockRead?.();
  }
  try {
    const boxes: SearchWarning[] = [];
    const finds = await searchProject(input.project, input.documents.promises, settings, {
      imageSource: input.imageSource,
      ...(now === undefined ? {} : { now }),
      onWarning: (box) => void boxes.push(box),
    });
    return { ids: finds.map(({ item }) => item.id), boxes };
  } catch (error) {
    throw error instanceof EditError ? searchStop(use, title, `a fault. ${error.message}`) : error;
  }
}

/** What each search of a compile found, by the documents that the compile reads. */
const found = new WeakMap<CompileInput['documents'], Map<string, Promise<Found>>>();

/**
 * What a collection's search finds. A compile runs each search once.
 *
 * @param input - The model as the compile reads it.
 * @param collection - The Search Results collection, or a saved search.
 * @param use - What the compile takes the search for, which a stop names.
 * @param clock - When the compile runs.
 * @returns The documents, and the boxes that it could not read.
 * @throws {@link UnsupportedError} When the compile can't run the search from the project's file.
 */
export function searched(
  input: CompileInput,
  collection: Collection,
  use: SearchUse,
  clock: CompileClock,
): Promise<Found> {
  const held = found.get(input.documents) ?? new Map<string, Promise<Found>>();
  found.set(input.documents, held);
  const key = `${use} ${collection.id}`;
  const running = held.get(key) ?? run(input, collection, use, clock);
  held.set(key, running);
  return running;
}

/** The IDs of the items that the binder still has, each once, in the order given. */
export function stillThere(input: CompileInput, ids: readonly string[]): string[] {
  const there = new Set(flatten(input.project.binder).map(({ id }) => id));
  return [...new Set(ids)].filter((id) => there.has(id));
}
