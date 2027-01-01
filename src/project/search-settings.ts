/**
 * Search collections: the Search Results collection, which keeps the last project search, and each
 * saved search, which keeps a search under a name of its own.
 *
 * Files that Scrivener wrote show a Search Results collection holding
 * `<SearchSettings Operator="Any" Type="All" CaseSensitive="No" IgnoreDiacritics="No">`, and saved
 * searches with each operator and each choice of Search In.
 */
import { EditError, isBlank, NotFoundError } from '../edit/edit-pieces.ts';
import { idsOf } from './project-ids.ts';
import type { TakesNew } from './project-ids.ts';
import type { CompileScope } from '../compile/compile-settings.ts';
import type { Collection, Scrivx, ScrivxColor, SearchSettings } from './scrivx.ts';

/** The type of the collection that keeps the last project search, named "Search Results". */
export const SEARCH_RESULTS = 'RecentSearch';

/** The type of a saved search collection. */
export const SAVED_SEARCH = 'SavedSearch';

/**
 * How a search's words match, by Scrivener's names: any of the words, all of them, the exact
 * phrase, the phrase as whole words, or a regular expression.
 */
export const SEARCH_OPERATORS = ['Any', 'All', 'Exact', 'WholeWord', 'RegEx'] as const;

/** How a search's words match. */
export type SearchOperator = (typeof SEARCH_OPERATORS)[number];

/**
 * What a search looks in, by Scrivener's names. `CustomMetaData` is the custom fields that its
 * `CustomIDs` names. A file holds several choices as a comma list in this order:
 * `Type="Title,Text,CustomMetaData"`.
 */
export const SEARCH_FIELDS = [
  'All',
  'Title',
  'Text',
  'Notes',
  'Synopsis',
  'Keywords',
  'Label',
  'Status',
  'SectionType',
  'CustomMetaData',
] as const;

/** What a search looks in. */
export type SearchField = (typeof SEARCH_FIELDS)[number];

/** A part of each item that a search can look in by itself: each Search In choice but All. */
export type SearchPart = Exclude<SearchField, 'All' | 'CustomMetaData'>;

/**
 * What a search looks in, as several Search In choices at once: every part of each item, or the
 * parts chosen, the custom fields chosen, and the snapshots.
 */
export interface LookIn {
  /**
   * `All`, every part of each item and its text and list custom fields, which hold its searchable
   * text, or only these parts.
   */
  parts: 'All' | readonly SearchPart[];
  /** The custom fields it looks in, by ID, besides those that `All` takes. */
  customIds: readonly string[];
  /**
   * Whether it looks in each item's snapshots too. Scrivener's search has no such choice, and `All`
   * never takes them, as snapshots are a backup.
   */
  snapshots: boolean;
}

/** Look in as Reset Search Options leaves it: everything, and no snapshots. */
export const EVERYTHING: LookIn = { parts: 'All', customIds: [], snapshots: false };

/** The name of the choice of custom fields, which `CustomIDs` names the fields of. */
export const CUSTOM = 'CustomMetaData';

/** Whether a name Scrivener writes for where a search looks is one part by itself. */
function isPart(type: string): type is SearchPart {
  return SEARCH_FIELDS.some((each) => each === type) && type !== 'All' && type !== CUSTOM;
}

/** What parts the choices of `Type`, as Scrivener writes several: `Title,Text,CustomMetaData`. */
export const TYPE_SEPARATOR = ',';

/** The golden turn, as a part of a whole turn, by which each new collection's hue moves on. */
const GOLDEN_TURN = 0.618_034;

/** The six sectors of the hue circle. */
const HUE_SECTORS = 6;

/**
 * The middle of the hue circle, in sectors from a channel's own hue. The channel is at its dimmest
 * there, and at its brightest two sectors or more away.
 */
const HUE_MIDDLE = HUE_SECTORS / 2;

/** The lowest a colour's channel goes, so that black text reads on it. */
const CHANNEL_FLOOR = 0.75;

/** How far above its floor a colour's channel goes. */
const CHANNEL_SPAN = 1 - CHANNEL_FLOOR;

/** How far round the hue circle green is from red, as a part of a turn. */
const GREEN_OFFSET = 2 / 3;

/** How far round the hue circle blue is from red, as a part of a turn. */
const BLUE_OFFSET = 1 / 3;

/** What parts the field IDs of `CustomIDs`, as Scrivener writes several: `mood;place`. */
export const CUSTOM_IDS_SEPARATOR = ';';

/**
 * What a search's settings look in, as Scrivener writes them: everything, or a comma list of the
 * parts and the custom fields, which `CustomIDs` names in a semicolon list. A name that the library
 * does not know looks in everything.
 *
 * @param settings - Where the search looks, as Scrivener writes it.
 * @returns What it looks in. Never the snapshots, which Scrivener's search does not look in.
 */
export function lookInOf({ type, customIds }: Pick<SearchSettings, 'type' | 'customIds'>): LookIn {
  const names = type.split(TYPE_SEPARATOR);
  const parts = names.filter(isPart);
  const custom = names.includes(CUSTOM);
  const known = parts.length + (custom ? 1 : 0) === names.length;
  if (!known || (custom && customIds === undefined)) {
    return EVERYTHING;
  }
  return {
    parts,
    customIds: custom ? customIds!.split(CUSTOM_IDS_SEPARATOR) : [],
    snapshots: false,
  };
}

/**
 * Where a search looks, as Scrivener writes it: `All`, or a comma list of the parts in Search In's
 * order, and `CustomMetaData` last, with `CustomIDs` the semicolon list of the fields' IDs, as
 * files Scrivener wrote with one field and with two show. Snapshots is never written,
 * as Scrivener's search has no such choice, and Look in with nothing else in it writes `All`.
 *
 * @param lookIn - What the search looks in.
 * @returns Its `Type`, and its `CustomIDs` where it looks in custom fields.
 */
export function lookInSettings({
  parts,
  customIds,
}: LookIn): Pick<SearchSettings, 'type' | 'customIds'> {
  if (parts === 'All') {
    return { type: 'All' };
  }
  const ordered = SEARCH_FIELDS.filter((field) => parts.some((part) => part === field));
  const names = customIds.length > 0 ? [...ordered, CUSTOM] : ordered;
  if (names.length === 0) {
    return { type: 'All' };
  }
  const type = names.join(TYPE_SEPARATOR);
  return customIds.length > 0
    ? { type, customIds: customIds.join(CUSTOM_IDS_SEPARATOR) }
    : { type };
}

/** The scope that searches only the Draft folder, as a file that Scrivener wrote holds it. */
export const DRAFT_SCOPE = 'Draft';

/**
 * A search with Scrivener's settings as Reset Search Options gives them: in everything, any of the
 * words, and every option off.
 *
 * @param search - What it searches for. Nothing by default.
 * @returns The settings.
 */
export const plainSearch = (search = ''): SearchSettings => ({
  operator: 'Any',
  type: 'All',
  caseSensitive: false,
  ignoreDiacritics: false,
  search,
});

/** Whether a collection keeps a search: the Search Results one, or a saved search. */
const keepsSearch = (collection: Collection, type: string) =>
  collection.type === type && collection.searchSettings !== undefined;

/**
 * Which documents a search looks through by their Include in Compile, by the name that the project's
 * file has for it. A file with no name for it looks through all of them.
 */
export const SEARCH_COMPILE_SETTINGS: ReadonlyMap<string | undefined, CompileScope> = new Map([
  [undefined, 'All'],
  ['Include', 'Included'],
  ['Exclude', 'Excluded'],
]);

/**
 * The project's saved searches, in the order its collections list them.
 *
 * @param project - The project, or anything with its collections.
 * @returns Each saved search collection with its settings.
 */
export const savedSearches = (
  project: Pick<Scrivx, 'collections'>,
): (Collection & {
  /** What the saved search looks for. */
  searchSettings: SearchSettings;
})[] =>
  project.collections.filter(
    (collection): collection is Collection & { searchSettings: SearchSettings } =>
      keepsSearch(collection, SAVED_SEARCH),
  );

/**
 * The last project search, as the Search Results collection keeps it.
 *
 * @param project - The project, or anything with its collections.
 * @returns Its settings, or none when the collection keeps no search.
 */
export const lastSearch = (project: Pick<Scrivx, 'collections'>): SearchSettings | undefined =>
  project.collections.find((collection) => keepsSearch(collection, SEARCH_RESULTS))?.searchSettings;

/**
 * A colour for the next new collection, as Scrivener gives each one a colour of its own: hues a
 * golden turn apart, each light enough to read black text on.
 */
function nextColor(count: number): ScrivxColor {
  const hue = (count * GOLDEN_TURN) % 1;
  const channel = (offset: number) => {
    const turn = (((hue + offset) % 1) + 1) % 1;
    const level = Math.max(0, Math.min(1, Math.abs(turn * HUE_SECTORS - HUE_MIDDLE) - 1));
    return Math.round((CHANNEL_FLOOR + level * CHANNEL_SPAN) * 1000) / 1000;
  };
  return [channel(0), channel(GREEN_OFFSET), channel(BLUE_OFFSET)];
}

/**
 * Keeps a search as a saved search collection, after the project's other collections, as Save
 * Search As Collection does.
 *
 * @param project - The project, changed in place.
 * @param title - The collection's name.
 * @param settings - The search.
 * @returns The new collection.
 * @throws {@link EditError} When the name is blank, or the search has nothing to search for.
 */
export function keepSearch(
  project: Pick<Scrivx, 'collections'> & TakesNew,
  title: string,
  settings: SearchSettings,
): Collection {
  if (isBlank(title)) {
    throw new EditError('A saved search needs a name.');
  }
  const name = title.trim();
  if (isBlank(settings.search)) {
    throw new EditError('A saved search needs something to find.');
  }
  const kept: Collection = {
    type: SAVED_SEARCH,
    id: idsOf(project)(`search ${name}`),
    color: nextColor(project.collections.length),
    title: name,
    searchSettings: { ...settings },
  };
  project.collections.push(kept);
  return kept;
}

/**
 * Removes a saved search collection, as its tab's − button does. The items it listed stay as they
 * are.
 *
 * @param project - The project, changed in place.
 * @param id - The collection's ID.
 * @throws {@link EditError} When the project has no saved search with that ID.
 */
export function forgetSearch(project: Pick<Scrivx, 'collections'>, id: string): void {
  const at = project.collections.findIndex(
    (collection) => collection.id === id && collection.type === SAVED_SEARCH,
  );
  if (at === -1) {
    throw new NotFoundError('saved search', 'The project has no such saved search.');
  }
  project.collections.splice(at, 1);
}
