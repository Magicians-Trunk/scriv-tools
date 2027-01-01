/**
 * What a project search finds: the binder items whose titles, text, notes, synopses, metadata and
 * custom fields match a search's settings, as Scrivener's Project Search lists them. It also gives
 * where in each the words matched. It looks in the snapshots too when asked, which Scrivener's
 * search does not. Research media hold no text it looks in.
 */
import { keepsText } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentReads, DocumentText } from '../document/document.ts';
import type { ImageSource } from '../document/image-source.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { checkboxValue, isChecked, listValueName, heldDate } from './custom-field-values.ts';
import { keywordTitles } from './keyword-titles.ts';
import { labelName, sectionTypeName, statusName } from './project.ts';
import { inScope } from '../compile/compile-contents.ts';
import { placedTypes } from '../compile/placed-types.ts';
import type { Project } from './project.ts';
import { EarlierSearch } from './earlier-search.ts';
import { IndexedTexts } from './indexed-text.ts';
import { matchingSnapshots } from './matching-snapshots.ts';
import { searchQuery, unprovenIn } from './search-query.ts';
import type { MatchRanges, SearchedValue, SearchQuery } from './search-query.ts';
import type { CustomField, SearchSettings } from './scrivx.ts';
import { DRAFT_SCOPE, lookInOf, SEARCH_COMPILE_SETTINGS } from './search-settings.ts';
import type { LookIn, SearchPart } from './search-settings.ts';
import { lookingThrough } from './looking-through.ts';
import type { LookedThrough } from './looking-through.ts';
import { oddCheckboxes, warnOnce } from './search-warnings.ts';
import type { SearchWarning } from './search-warnings.ts';
import type { SnapshotText } from './snapshot-text.ts';
import type { Snapshot } from './snapshots.ts';

/**
 * What an item holds in one of the places a search looks in, as plain text: a part of the item, a
 * custom field, or a snapshot of its text.
 */
export type SearchedText =
  | {
      /** The part of the item. */
      field: SearchPart;
      /** What it says, each paragraph or keyword on a line. */
      text: string;
    }
  | CustomText
  | SnapshotSearched;

/** A snapshot of an item's text, as a search reads it. */
export interface SnapshotSearched {
  /** Always `Snapshots`. */
  field: 'Snapshots';
  /** The snapshot's title and date. */
  snapshot: Pick<Snapshot, 'title' | 'date'>;
  /** What it says, each paragraph on a line. */
  text: string;
}

/**
 * A snapshot that matches a search by itself, with what the search read of it, so that a replace
 * reads and parses its RTF no more.
 */
export interface SnapshotFound extends SnapshotSearched {
  /** Its text, parsed from its RTF. */
  document: DocumentText;
  /** Its RTF and its entry in `snapshot.indexes`, as its files hold them. */
  held: SnapshotText;
}

/** A place of an item that a search can look in: a part of the item, or a custom field by its ID. */
export type SearchedPlace =
  | {
      /** The part of the item. */
      field: SearchPart;
    }
  | Pick<CustomText, 'field' | 'id'>;

/** What an item holds in a custom field, as the search reads it. */
export interface CustomText {
  /** Always `CustomMetaData`. */
  field: 'CustomMetaData';
  /** The field's ID. */
  id: string;
  /** The value: a text field's text, a list field's option, a checkbox's `Yes` or `No`, a date. */
  text: string;
  /** For a checkbox, whether it is ticked, which only its words find. */
  checked?: boolean;
  /** For a date that reads, the date, which the date search syntax finds too. */
  when?: Date;
}

/** What an item holds in a custom field, if anything. */
function customText(field: CustomField, value: string | undefined): CustomText[] {
  const { id } = field;
  if (field.type === 'Checkbox') {
    const checked = isChecked(field, value);
    return [{ field: 'CustomMetaData', id, text: checkboxValue(checked), checked }];
  }
  if (!value) {
    return [];
  }
  if (field.type === 'List') {
    return [{ field: 'CustomMetaData', id, text: listValueName(field, value) }];
  }
  const when = field.type === 'Date' ? heldDate(value) : undefined;
  return [{ field: 'CustomMetaData', id, text: value, ...(when && { when }) }];
}

/**
 * What an item holds in each place a search can look in, as plain text: its title, its text and
 * notes as the search index holds them, its synopsis, its keywords, label, status and section
 * type by name, and each custom field of the project. A PDF or other media file has no text of
 * its own to look in. It reads the files of the places that `looked` takes alone.
 *
 * @param project - The project.
 * @param documents - Its documents as promises.
 * @param item - The item.
 * @param given - The section type each item takes from its place, as `placedTypes` gives it, for a
 *   caller that looks through many items.
 * @param looked - Whether the search looks in a place. Every place by default.
 * @param indexed - What gives a text as the search index holds it, for a caller that looks through
 *   many items.
 * @returns Each place that it looked in and that holds something.
 * @throws Error What stopped a read of one of the item's documents.
 */
export async function searchedTexts(
  project: Project,
  documents: DocumentReads,
  item: BinderItem,
  given?: ReturnType<typeof placedTypes>,
  looked: (place: SearchedPlace) => boolean = () => true,
  indexed: IndexedTexts = new IndexedTexts({ project }),
): Promise<SearchedText[]> {
  const placed = given ?? placedTypes(project);
  const typeId = () => item.metadata?.sectionType?.id || placed(item).id;
  const reads: [SearchPart, () => Promise<string> | string | undefined][] = [
    ['Title', () => item.title],
    ['Text', async () => (keepsText(item.type) ? indexed.of(await documents.text(item.id)) : '')],
    ['Notes', async () => indexed.of(await documents.text(item.id, 'notes'))],
    ['Synopsis', () => documents.synopsis(item.id)],
    ['Keywords', () => keywordTitles(project, item).join('\n')],
    ['Label', () => labelName(project, item)],
    ['Status', () => statusName(project, item)],
    ['SectionType', () => sectionTypeName(project, typeId())],
  ];
  const found: SearchedText[] = [];
  for (const [field, read] of reads) {
    const text = looked({ field }) ? await read() : undefined;
    if (text) {
      found.push({ field, text });
    }
  }
  const custom = project.customFields
    .filter(({ id }) => looked({ field: 'CustomMetaData', id }))
    .flatMap((field) => customText(field, item.metadata?.custom[field.id]));
  return [...found, ...custom];
}

/** An item a search looked through, and how deep in the binder it is. */
export interface Searched {
  item: BinderItem;
  level: number;
}

/**
 * The items a search looks through, in binder order: only those in the Draft folder for one scoped
 * to it, and none in the Trash or the templates folder where it leaves those out. A search of
 * included or excluded documents goes by their Include in Compile.
 *
 * @param project - The project.
 * @param settings - The search's scope and what it leaves out.
 * @returns Each item, with how deep in the binder it is.
 */
export function searchedItems(project: Project, settings: SearchSettings): Searched[] {
  const found: Searched[] = [];
  const scope = SEARCH_COMPILE_SETTINGS.get(settings.compileSetting) ?? 'All';
  const walk = (items: BinderItem[], level: number) => {
    for (const item of items) {
      if (settings.excludeTrash && item.type === 'TrashFolder') {
        continue;
      }
      if (settings.excludeTemplates && item.id === project.templateFolderId) {
        continue;
      }
      if (inScope(item, scope)) {
        found.push({ item, level });
      }
      walk(item.children, level + 1);
    }
  };
  const draft = project.binder.find((item) => item.type === 'DraftFolder');
  if (settings.scope === DRAFT_SCOPE) {
    walk(draft?.children ?? [], 1);
  } else {
    walk(project.binder, 0);
  }
  return found;
}

/** A checkbox's or a date's value, which a search finds by what it means. */
function valueOf(searched: SearchedText): SearchedValue | undefined {
  if (searched.field !== 'CustomMetaData') {
    return undefined;
  }
  if (searched.checked !== undefined) {
    return { checked: searched.checked };
  }
  return searched.when === undefined ? undefined : { when: searched.when };
}

/** Whether what a place holds finds each term: a checkbox only by its words, a date also as text. */
function foundIn(query: SearchQuery, searched: SearchedText): boolean[] {
  const value = valueOf(searched);
  if (!value) {
    return query.found(searched.text);
  }
  const held = query.foundValue(value);
  if ('checked' in value) {
    return held;
  }
  return query.found(searched.text).map((found, at) => found || held[at]!);
}

/** Whether what a place holds has any term the search must not find. */
function excludedIn(query: SearchQuery, searched: SearchedText): boolean {
  const value = valueOf(searched);
  if (value && query.excludedValue(value)) {
    return true;
  }
  return !(value && 'checked' in value) && query.excluded(searched.text);
}

/** Whether a search found a checkbox or a date by what it means, and not by its text. */
function isFoundWhole(query: SearchQuery, searched: SearchedText): boolean {
  const value = valueOf(searched);
  return value !== undefined && query.foundValue(value).some(Boolean);
}

/**
 * How many matches a line of what a place holds has, as a replace of them counts them: one for a
 * checkbox or a date that the search found by what it means.
 *
 * @param query - The search's words.
 * @param searched - What the place holds.
 * @returns How many matches each of its lines has, for a line where `rangesIn` gives any.
 */
export const matchesIn = (query: SearchQuery, searched: SearchedText): ((line: string) => number) =>
  isFoundWhole(query, searched) ? () => 1 : (line) => query.count(line);

/**
 * Where in a line of what a place holds the search matched: the whole line where it found a
 * checkbox or a date by what it means, and otherwise each match in its text.
 *
 * @param query - The search's words.
 * @param searched - What the place holds.
 * @returns Where in each of its lines the search matched.
 */
export function rangesIn(
  query: SearchQuery,
  searched: SearchedText,
): (line: string) => MatchRanges {
  if (isFoundWhole(query, searched)) {
    return (line) => [[0, line.length]];
  }
  const value = valueOf(searched);
  if (value && 'checked' in value) {
    return () => [];
  }
  return (line) => query.ranges(line);
}

/** Whether what an item holds matches a search, by its operator. */
function matches(query: SearchQuery, texts: SearchedText[], all: boolean): boolean {
  if (query.everything) {
    return texts.length > 0;
  }
  if (texts.some((searched) => excludedIn(query, searched))) {
    return false;
  }
  // A search of only words it must not find, or of only dates, lists every other item.
  if (query.terms === 0) {
    return query.nots > 0 || query.dates > 0;
  }
  const found = texts.map((searched) => foundIn(query, searched));
  const seen = Array.from({ length: query.terms }, (_, at) => found.some((each) => each[at]));
  return all ? seen.every(Boolean) : seen.some(Boolean);
}

/** An item a search found, and what it holds in the places the search looked. */
export interface SearchFind {
  /** The item. */
  item: BinderItem;
  /** What it holds in each place the search looked, matched or not, and each snapshot that matched. */
  texts: SearchedText[];
}

/** The custom field types that All looks in: those that hold text. */
const ALL_TAKES: readonly CustomField['type'][] = ['Text', 'List'];

/** Whether Look in takes a place. */
function takes(project: Project, lookIn: LookIn): (place: SearchedPlace) => boolean {
  const all = lookIn.parts === 'All';
  const inAll = new Set(
    project.customFields.filter(({ type }) => all && ALL_TAKES.includes(type)).map(({ id }) => id),
  );
  return (place) => {
    if (place.field === 'CustomMetaData') {
      return lookIn.customIds.includes(place.id) || inAll.has(place.id);
    }
    return lookIn.parts === 'All' || lookIn.parts.includes(place.field);
  };
}

/** What a search looks in, when it runs, and what hears of its progress, past its settings. */
export interface SearchOptions extends LookedThrough {
  /** What it looks in. What its settings say by default. */
  lookIn?: LookIn;
  /** The time of the search, which the date search syntax counts back from. Now by default. */
  now?: Date;
  /**
   * Where the project's image files are, for a project whose folder is not its real place, so that
   * a text names a linked image only where its file is not there. By default, beside the project.
   */
  imageSource?: ImageSource | undefined;
  /** Hears of each Checkbox field that holds another value than Yes or No, once a field. */
  onWarning?: (warning: SearchWarning) => void;
  /**
   * What the last search with these settings and this Look in left, which this one takes up and adds
   * to. The documents must be ones that nobody changes where they stand, as `keptDocuments` gives.
   */
  earlier?: EarlierSearch;
}

/**
 * Searches a project, as Project Search does, and lists what it finds in binder order. It looks in
 * the places that Look in names, and matches each word anywhere in the item. With Snapshots in Look
 * in, an item is found also where one of its snapshots matches by itself. Invert Results lists what
 * does not match instead. It reads one item's documents after another, and only those that it looks
 * in.
 *
 * @param project - The project.
 * @param documents - Its documents as promises.
 * @param settings - The search.
 * @param options - What it looks in, when it runs, and what hears how far it got.
 * @returns Each item found, with what it holds where the search looked.
 * @throws {@link EditError} When a regular expression search's pattern does not read, or no sample
 *   shows what Scrivener finds, as `unprovenIn` says.
 * @throws Error What stopped a read of a document or a snapshot.
 */
export async function searchProject(
  project: Project,
  documents: DocumentReads,
  settings: SearchSettings,
  {
    lookIn = lookInOf(settings),
    now = new Date(),
    imageSource,
    onLooked,
    onWarning,
    earlier = new EarlierSearch(),
  }: SearchOptions = {},
): Promise<SearchFind[]> {
  const unproven = unprovenIn(settings, lookIn);
  if (unproven !== undefined) {
    throw new EditError(`The search has ${unproven}.`);
  }
  const query = searchQuery(settings, now);
  const all = settings.operator === 'All';
  const looked = takes(project, lookIn);
  const matching = (texts: SearchedText[]) => matches(query, texts, all);
  const placed = placedTypes(project);
  const indexed = new IndexedTexts({ project, imageSource }, earlier.indexed);
  const finds: SearchFind[] = [];
  const warn = warnOnce(onWarning);
  for (const { item } of lookingThrough(searchedItems(project, settings), onLooked)) {
    const read = await searchedTexts(project, documents, item, placed, looked, indexed);
    const { texts, isMatch } = earlier.matched(item.id, read, matching);
    oddCheckboxes(project, item, looked).forEach(warn);
    const snapshots = lookIn.snapshots
      ? await matchingSnapshots(project, item, matching, indexed)
      : [];
    const found = query.dated(item) && (isMatch || snapshots.length > 0);
    if (found === !settings.invert) {
      finds.push({ item, texts: [...texts, ...snapshots] });
    }
  }
  return settings.findDuplicates ? duplicatesIn(finds) : finds;
}

/** What an item holds in each place that a search looked in, as one key. */
const heldKey = ({ texts }: SearchFind) => JSON.stringify(texts);

/**
 * The finds that hold the same as another find in every place that the search looked in, as Find
 * Duplicates lists them. It looks through what the search found alone. A find that holds nothing in
 * those places is left out: no sample shows one.
 */
function duplicatesIn(all: readonly SearchFind[]): SearchFind[] {
  const finds = all.filter(({ texts }) => texts.some(({ text }) => text.trim() !== ''));
  const alike = Map.groupBy(finds, heldKey);
  return finds.filter((find) => alike.get(heldKey(find))!.length > 1);
}
