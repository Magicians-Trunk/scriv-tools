/**
 * The words of a scrubbed copy's project file swapped through a word map, in the typed model. The
 * names Scrivener gives a new project stay as written unless the map lists their words.
 */
import type { BinderItem, BinderItemType, Bookmark } from '../binder/binder-item.ts';
import type { Collection, Completion, CustomField, Keyword, Scrivx } from './scrivx.ts';
import { swapWords } from './scrub-words.ts';
import type { WordMap } from './scrub-words.ts';

/**
 * The names Scrivener gives the lists of a project made from its Blank starter, as
 * `test/fixtures/blank.scriv` holds them (a test holds this to it): the binder's top Draft,
 * Research and Trash folders' titles, by the folder's type, the collections it cannot remove, the
 * section types, and the label and status lists' titles and entries, No Label and No Status among
 * them.
 */
export const SCRIVENER_NAMES = {
  binder: {
    DraftFolder: 'Draft',
    ResearchFolder: 'Research',
    TrashFolder: 'Trash',
  },
  collections: ['Binder', 'Search Results'],
  sectionTypes: ['Heading', 'Sub-Heading', 'Section'],
  labelTitle: 'Label',
  labels: ['No Label', 'Red', 'Orange', 'Yellow', 'Green', 'Blue', 'Purple'],
  statusTitle: 'Status',
  statuses: [
    'No Status',
    'To Do',
    'In Progress',
    'First Draft',
    'Revised Draft',
    'Final Draft',
    'Done',
  ],
} as const satisfies {
  binder: Partial<Record<BinderItemType, string>>;
  collections: readonly string[];
  sectionTypes: readonly string[];
  labelTitle: string;
  labels: readonly string[];
  statusTitle: string;
  statuses: readonly string[];
};

/** A list's entry renamed by `name`. */
const named =
  (name: (text: string) => string) =>
  <T extends { name: string }>(it: T): T => ({ ...it, name: name(it.name) });

/** The parts of a project file whose words the scrub swaps. */
type ScrivxWords = Pick<
  Scrivx,
  | 'binder'
  | 'collections'
  | 'keywords'
  | 'sectionTypes'
  | 'labelSettings'
  | 'statusSettings'
  | 'customFields'
  | 'projectBookmarks'
  | 'autoComplete'
>;

/** Swaps a text's words. */
type Swap = (text: string) => string;

/** Swaps a list's name, keeping the words the map lacks of one of `own`, Scrivener's own names. */
type ListName = (own: readonly string[]) => Swap;

/**
 * Swaps a binder item's words: its title, its bookmarks' titles, and the values of its text
 * custom metadata, the `textFields`, and its children's. A top folder keeps the words the map
 * lacks of Scrivener's title.
 */
function binderItemSwap(
  swap: Swap,
  listName: ListName,
  textFields: Set<string>,
  bookmark: (it: Bookmark) => Bookmark,
): (it: BinderItem, top?: boolean) => BinderItem {
  const binderNames: Partial<Record<BinderItemType, string>> = SCRIVENER_NAMES.binder;
  /** Swaps an item's words. A top folder keeps the words the map lacks of Scrivener's title. */
  const item = (it: BinderItem, top = false): BinderItem => {
    const own = top ? binderNames[it.type] : undefined;
    return {
      ...it,
      ...(it.title !== undefined && {
        title: listName(own === undefined ? [] : [own])(it.title),
      }),
      ...(it.metadata && {
        metadata: {
          ...it.metadata,
          custom: Object.fromEntries(
            Object.entries(it.metadata.custom).map(([id, value]) => [
              id,
              textFields.has(id) ? swap(value) : value,
            ]),
          ),
        },
      }),
      bookmarks: it.bookmarks.map(bookmark),
      children: it.children.map((child) => item(child)),
    };
  };
  return item;
}

/**
 * Swaps a collection's title and its saved search's text. Each word that the map lacks of the
 * search goes into `missing`, and into `searches` under the search's title.
 */
function collectionSwap(
  words: WordMap,
  missing: Set<string>,
  searches: Map<string, Set<string>>,
  listName: ListName,
): (it: Collection) => Collection {
  const collectionTitle = listName(SCRIVENER_NAMES.collections);
  /** A saved search's text swapped, each word the map lacks given under the search's title. */
  const searchText = (title: string, search: string): string => {
    const lacked = new Set<string>();
    const swapped = swapWords(search, words, lacked);
    for (const word of lacked) {
      missing.add(word);
      searches.set(title, (searches.get(title) ?? new Set()).add(word));
    }
    return swapped;
  };
  return ({ searchSettings, ...it }: Collection): Collection => ({
    ...it,
    title: collectionTitle(it.title),
    ...(searchSettings && {
      searchSettings: {
        ...searchSettings,
        search: searchText(it.title, searchSettings.search),
      },
    }),
  });
}

/**
 * The words a project file holds swapped: each binder item's title, bookmarks' titles and the
 * values of its text custom metadata, each collection's and keyword's title and a saved search's
 * text, each section type's name, the label and status lists' titles and names, each custom
 * metadata field's title and list options, the project's bookmarks' titles and its auto-complete
 * words. A name that is Scrivener's own (see `SCRIVENER_NAMES`), of a list or of a top Draft,
 * Research or Trash folder, has the words the map lists swapped, and keeps the rest as written,
 * never missing. The scrub swaps an item of another kind or place with that title like any other.
 * It swaps a saved search's text like any other, its own names among it. Everything else stays as
 * it is, a list or checkbox field's value, a date and a saved search's other settings among them.
 *
 * @param scrivx - The project file, as the model reads it.
 * @param words - The word map (see `checkWordMap`).
 * @param missing - Where the function puts each word that the map does not hold. The word stays
 *   as it is.
 * @param searches - Where the function also puts each word of a saved search's text that the map
 * does not hold, under the search's title as written.
 * @returns Those parts of the project file, swapped.
 */
export function swapScrivxWords(
  scrivx: ScrivxWords,
  words: WordMap,
  missing: Set<string>,
  searches = new Map<string, Set<string>>(),
): ScrivxWords {
  const swap = (text: string) => swapWords(text, words, missing);
  /** Swaps a list's name, and keeps the words the map lacks of one of Scrivener's own names. */
  const listName =
    (own: readonly string[]) =>
    (text: string): string =>
      swapWords(text, words, own.includes(text) ? new Set() : missing);
  const textFields = new Set(
    scrivx.customFields.filter((field) => field.type === 'Text').map(({ id }) => id),
  );
  const bookmark = (it: Bookmark): Bookmark => ({
    ...it,
    title: swap(it.title),
  });
  const item = binderItemSwap(swap, listName, textFields, bookmark);
  const collection = collectionSwap(words, missing, searches, listName);
  const keyword = (it: Keyword): Keyword => ({
    ...it,
    title: swap(it.title),
    children: it.children.map(keyword),
  });
  const field = (it: CustomField): CustomField => ({
    ...it,
    title: swap(it.title),
    ...(it.listOptions && {
      listOptions: {
        none: swap(it.listOptions.none),
        options: it.listOptions.options.map(named(swap)),
      },
    }),
  });
  const completion = (it: Completion): Completion => ({
    ...it,
    word: swap(it.word),
  });
  const { labelSettings: labels, statusSettings: statuses, sectionTypes } = scrivx;
  return {
    binder: scrivx.binder.map((it) => item(it, true)),
    collections: scrivx.collections.map(collection),
    ...(scrivx.keywords && { keywords: scrivx.keywords.map(keyword) }),
    sectionTypes: {
      ...sectionTypes,
      definitions: sectionTypes.definitions.map(named(listName(SCRIVENER_NAMES.sectionTypes))),
    },
    labelSettings: {
      ...labels,
      title: listName([SCRIVENER_NAMES.labelTitle])(labels.title),
      labels: labels.labels.map(named(listName(SCRIVENER_NAMES.labels))),
    },
    statusSettings: {
      ...statuses,
      title: listName([SCRIVENER_NAMES.statusTitle])(statuses.title),
      statuses: statuses.statuses.map(named(listName(SCRIVENER_NAMES.statuses))),
    },
    customFields: scrivx.customFields.map(field),
    ...(scrivx.projectBookmarks && {
      projectBookmarks: scrivx.projectBookmarks.map(bookmark),
    }),
    ...(scrivx.autoComplete && {
      autoComplete: scrivx.autoComplete.map(completion),
    }),
  };
}
