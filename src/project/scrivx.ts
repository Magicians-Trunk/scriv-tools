/**
 * The project file, `<name>.scrivx`: the binder and everything the project keeps beside it,
 * read whole into objects and written back as Scrivener writes it.
 */
import { z } from 'zod';
import {
  attribute,
  child,
  element,
  listElement,
  list,
  optionalAttribute,
  optionalChild,
  optionalList,
  optionalTextChild,
  repeated,
  string,
  text,
  textChild,
  textElement,
  yesNo,
} from '../xml/xml-codec.ts';
import { color, oneOf } from '../xml/xml-values.ts';
import { writeXml } from '../xml/xml-write.ts';
import type { Codec } from '../xml/xml-codec.ts';
import { binderItem, bookmark, ids } from '../binder/binder-item.ts';
import type { BinderItem, Bookmark } from '../binder/binder-item.ts';
import { printSettings } from './print-settings.ts';
import type { PrintSettings } from './print-settings.ts';
import { projectTargets, writingHistory } from './project-targets.ts';
import type { ProjectTargets, RecentWritingHistory } from './project-targets.ts';

/** The kinds a custom metadata field can be. */
export const CUSTOM_FIELD_TYPES = ['Text', 'Checkbox', 'List', 'Date'] as const;

/** A custom metadata field's kind. */
export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

/** The schema of a colour: red, green and blue, each from 0 to 1. */
export const scrivxColorSchema = z.array(z.number());

/** A colour: red, green and blue, each from 0 to 1. See `scrivxColorSchema`. */
export type ScrivxColor = z.infer<typeof scrivxColorSchema>;

/**
 * A search collection's settings, and what it searches for, as its `<SearchSettings>` element holds
 * them. Scrivener writes `Operator`, `Type`, `CaseSensitive` and `IgnoreDiacritics` on every one;
 * the rest it writes only when they have a value. `search-settings.ts` names the values.
 */
export interface SearchSettings {
  /** How the search's words match, such as `Any` of them, as Scrivener names the choice. */
  operator: string;
  /** What the search looks in, such as `All` or `Text`, as Scrivener names it. */
  type: string;
  /** The custom fields it looks in, when it looks in custom fields. */
  customIds?: string;
  /** Which items it looks through, as Scrivener names the choice. */
  scope?: string;
  /** Whether it leaves out the items in the Trash. */
  excludeTrash?: boolean;
  /** Whether it leaves out the items in the project's templates folder. */
  excludeTemplates?: boolean;
  /** Which items it looks through by Include in Compile, as Scrivener names the choice. */
  compileSetting?: string;
  /** Whether the search matches letter case. */
  caseSensitive: boolean;
  /** Whether the search treats accented letters as plain ones. */
  ignoreDiacritics: boolean;
  /** Whether it lists the items that do not match, rather than those that do. */
  invert?: boolean;
  /** Whether it lists only the items that match and have the same content as another. */
  findDuplicates?: boolean;
  /** What it searches for. */
  search: string;
}

/** A collection of binder items: the binder itself, search results, a saved search, or a list. */
export interface Collection {
  /** `Binder`, `RecentSearch`, `SavedSearch` or `Arbitrary`, a list of chosen items. */
  type: string;
  /** Its ID. */
  id: string;
  /** Its tab's colour. */
  color: ScrivxColor;
  /** Its name. */
  title: string;
  /** How Scrivener groups its items when it shows them, as Scrivener names the choice. */
  groupMode?: string;
  /** A search collection's search. */
  searchSettings?: SearchSettings;
  /** The binder IDs of the items a list holds, in its order. */
  binderIds?: string[];
}

/**
 * Scrivener's own collections, the Binder and search results tabs: every project has one of each,
 * and neither can be removed.
 */
export const SCRIVENER_COLLECTIONS: ReadonlySet<string> = new Set(['Binder', 'RecentSearch']);

/**
 * Whether a collection's colour is Scrivener's own rather than the project's: the Binder and search
 * results tabs take one colour in every project, set in Scrivener's Appearance settings, which
 * Scrivener writes into each project it saves.
 *
 * @param collection - The collection.
 * @returns `true` for the `Binder` and `RecentSearch` collections.
 */
export const takesScrivenerColour = ({ type }: Pick<Collection, 'type'>) =>
  SCRIVENER_COLLECTIONS.has(type);

/** A keyword, and the keywords filed under it. */
export interface Keyword {
  /** Its ID, which items name it by. */
  id: string;
  /** The keyword itself. */
  title: string;
  /** The colour that Scrivener shows it in. */
  color: ScrivxColor;
  /** The keywords filed under it. */
  children: Keyword[];
}

/** A section type's ID and its name. */
export interface SectionTypeDefinition {
  /** Its ID, which items and layouts name it by. */
  id: string;
  /** Its name. */
  name: string;
}

/** Section type IDs by level, from the first level down. The last covers every deeper one. */
export interface LevelTypes {
  /** For folders. */
  folders: string[];
  /** For documents with documents beneath them. */
  containers: string[];
  /** For documents with none beneath them. */
  files: string[];
}

/** The project's section types, and the one each kind of item takes at each level. */
export interface SectionTypes {
  /** The section types. */
  definitions: SectionTypeDefinition[];
  /** The section type an item takes by its kind and level, unless it names its own. */
  levels: LevelTypes;
}

/** One of the project's labels. */
export interface Label {
  /** Its ID, which items name it by; `-1` for No Label. */
  id: string;
  /** Its colour: red, green and blue, each from 0 to 1. */
  color?: ScrivxColor;
  /** Its name. */
  name: string;
}

/** The project's label list. */
export interface LabelSettings {
  /** What the project calls its labels. */
  title: string;
  /** The ID of the label a new item takes; `-1` for none. */
  defaultId: string;
  /** The labels, in the order the project lists them, No Label among them. */
  labels: Label[];
}

/** One of the project's statuses. */
export interface Status {
  /** Its ID, which items name it by; `-1` for No Status. */
  id: string;
  /** Its name. */
  name: string;
}

/** The project's status list. */
export interface StatusSettings {
  /** What the project calls its statuses. */
  title: string;
  /** The ID of the status a new item takes; `-1` for none. */
  defaultId: string;
  /** The statuses, in the order the project lists them, No Status among them. */
  statuses: Status[];
}

/** An entry of a list: an option of a list field. */
export interface ListOption {
  /** Its ID, which items name it by. */
  id: string;
  /** Its name. */
  name: string;
}

/** A list field's options, and the name for none of them. */
export interface ListOptions {
  /** The name shown when an item has none of the options. */
  none: string;
  /** The options, in order. */
  options: ListOption[];
}

/** One of the project's custom metadata fields, as its `.scrivx` file defines it. */
export interface CustomField {
  /** Its ID, which items hold their values by. */
  id: string;
  /** What it holds: text, a checkbox, a choice from a list, or a date. */
  type: CustomFieldType;
  /** Whether a text field's value wraps. */
  wraps?: boolean;
  /** The colour that Scrivener shows it in: red, green and blue, each from 0 to 1. */
  color?: ScrivxColor;
  /** The alignment of its value, such as `Left`. */
  align?: string;
  /** Whether a checkbox is ticked on an item that nobody set. */
  defaultChecked?: boolean;
  /** How a date prints, which a custom format spells out in `dateFormat`. */
  dateType?: string;
  /** Whether dates ignore time zones. */
  absolute?: boolean;
  /** Its title, which a person knows it by. */
  title: string;
  /** A date field's custom format, when `dateType` says it has one. */
  dateFormat?: string;
  /** A list field's options. */
  listOptions?: ListOptions;
}

/** A word the editor offers to complete, and where. */
export interface Completion {
  /** Where Scrivener offers the word, as Scrivener names the place. */
  scope: string;
  /** The word. */
  word: string;
}

/** A binder item kept in step with an external folder, and its number there. */
export interface SyncItem {
  /** The item's binder ID. */
  id: string;
  /** The number its file carries in the external folder. */
  number: string;
}

/** Everything in the `.scrivx` file. */
export interface Scrivx {
  /** The project's own ID. */
  identifier: string;
  /** The file format's version. */
  version: string;
  /** The Scrivener that last saved the project: its version, such as `SCRMAC-3.5.2-17487`. */
  creator: string;
  /** The device it was last saved on, as the file names it, and written back as it is. */
  device: string;
  /** The project's author. */
  author: string;
  /** When the project was last saved, as Scrivener stamps a date. */
  modified: string;
  /** An ID that changes at each save of the project. */
  modId: string;
  /** The binder's items at the top. */
  binder: BinderItem[];
  /** The project's collections. */
  collections: Collection[];
  /** The project's keywords. None when its file lists none. */
  keywords?: Keyword[];
  /** The section types, and which each kind of item takes at each level. */
  sectionTypes: SectionTypes;
  /** The label list. */
  labelSettings: LabelSettings;
  /** The status list. */
  statusSettings: StatusSettings;
  /** The custom metadata fields, in order. */
  customFields: CustomField[];
  /** The project's bookmarks. None when its file lists none. */
  projectBookmarks?: Bookmark[];
  /** The draft and session targets. */
  targets: ProjectTargets;
  /** The day's word and character counts, for the writing history. */
  writingHistory: RecentWritingHistory;
  /** The ID of the templates folder, from `TemplateFolderUUID`, when the file has one. */
  templateFolderId?: string;
  /** The ID of the bookmarks folder, from `BookmarksFolderUUID`, when the file has one. */
  bookmarksFolderId?: string;
  /** The project's own auto-complete words. */
  autoComplete?: Completion[];
  /** The print settings. */
  printSettings: PrintSettings;
  /** Which items stay in step with an external folder, and their numbers there. */
  externalSyncMap?: SyncItem[];
}

const collection = element<Collection>('Collection', {
  type: attribute('Type', string),
  id: attribute('ID', string),
  color: attribute('Color', color),
  title: textChild('Title', string),
  groupMode: optionalTextChild('GroupMode', string),
  searchSettings: optionalChild(
    element<SearchSettings>('SearchSettings', {
      operator: attribute('Operator', string),
      type: attribute('Type', string),
      customIds: optionalAttribute('CustomIDs', string),
      scope: optionalAttribute('Scope', string),
      excludeTrash: optionalAttribute('ExcludeTrash', yesNo),
      excludeTemplates: optionalAttribute('ExcludeTemplates', yesNo),
      compileSetting: optionalAttribute('CompileSetting', string),
      caseSensitive: attribute('CaseSensitive', yesNo),
      ignoreDiacritics: attribute('IgnoreDiacritics', yesNo),
      invert: optionalAttribute('Invert', yesNo),
      findDuplicates: optionalAttribute('FindDuplicates', yesNo),
      search: text(string),
    }),
  ),
  binderIds: optionalTextChild('BinderUUIDs', ids),
});

const keyword: Codec<Keyword> = element<Keyword>('Keyword', {
  id: attribute('ID', string),
  title: textChild('Title', string),
  color: textChild('Color', color),
  // Read through the codec at use, because this definition is still in progress here.
  children: list('Children', {
    name: 'Keyword',
    read: (found, unknown) => keyword.read(found, unknown),
    write: (item) => keyword.write(item),
  }),
});

const levelTypes = element<LevelTypes>('LevelTypes', {
  folders: list('Folders', textElement('Type', string)),
  containers: list('Containers', textElement('Type', string)),
  files: list('Files', textElement('Type', string)),
});

const sectionTypes = element<SectionTypes>('SectionTypes', {
  definitions: list(
    'TypeDefinitions',
    element<SectionTypeDefinition>('Type', { id: attribute('ID', string), name: text(string) }),
  ),
  levels: child(levelTypes),
});

const labelSettings = element<LabelSettings>('LabelSettings', {
  title: textChild('Title', string),
  defaultId: textChild('DefaultLabelID', string),
  labels: list(
    'Labels',
    element<Label>('Label', {
      id: attribute('ID', string),
      color: optionalAttribute('Color', color),
      name: text(string),
    }),
  ),
});

const statusSettings = element<StatusSettings>('StatusSettings', {
  title: textChild('Title', string),
  defaultId: textChild('DefaultStatusID', string),
  statuses: list(
    'StatusItems',
    element<Status>('Status', { id: attribute('ID', string), name: text(string) }),
  ),
});

const customField = element<CustomField>('MetaDataField', {
  id: attribute('ID', string),
  type: attribute('Type', oneOf('custom field type', CUSTOM_FIELD_TYPES, 'Text')),
  wraps: optionalAttribute('Wraps', yesNo),
  color: optionalAttribute('Color', color),
  align: optionalAttribute('Align', string),
  defaultChecked: optionalAttribute('Default', yesNo),
  dateType: optionalAttribute('DateType', string),
  absolute: optionalAttribute('Absolute', yesNo),
  title: textChild('Title', string),
  dateFormat: optionalTextChild('DateFormat', string),
  listOptions: optionalChild(
    element<ListOptions>('ListOptions', {
      none: attribute('None', string),
      options: repeated(
        element<ListOption>('Option', { id: attribute('ID', string), name: text(string) }),
      ),
    }),
  ),
});

/**
 * The device that a project says saved it when it names no machine: what a fixture and every
 * project this repository publishes say. A save keeps the device a project file names, and a new
 * project names the machine that makes it.
 */
export const NEUTRAL_DEVICE = 'Mac';

/** The `.scrivx` file. */
export const scrivxFile = element<Scrivx>('ScrivenerProject', {
  identifier: attribute('Identifier', string),
  version: attribute('Version', string),
  creator: attribute('Creator', string),
  device: attribute('Device', string),
  author: attribute('Author', string),
  modified: attribute('Modified', string),
  modId: attribute('ModID', string),
  // Written even when empty: a file with no binder element is not a project with an empty binder.
  binder: child(listElement('Binder', binderItem)),
  collections: list('Collections', collection),
  keywords: optionalList('Keywords', keyword),
  sectionTypes: child(sectionTypes),
  labelSettings: child(labelSettings),
  statusSettings: child(statusSettings),
  customFields: list('CustomMetaDataSettings', customField),
  projectBookmarks: optionalList('ProjectBookmarks', bookmark),
  targets: child(projectTargets),
  writingHistory: child(writingHistory),
  templateFolderId: optionalTextChild('TemplateFolderUUID', string),
  bookmarksFolderId: optionalTextChild('BookmarksFolderUUID', string),
  autoComplete: optionalList(
    'AutoCompleteList',
    element<Completion>('Completion', { scope: attribute('Scope', string), word: text(string) }),
  ),
  printSettings: child(printSettings),
  externalSyncMap: optionalList(
    'ExternalSyncMap',
    element<SyncItem>('SyncItem', { id: attribute('ID', string), number: text(string) }),
  ),
});

/** The `.scrivx` file, as Scrivener writes it. */
export function writeScrivx(project: Scrivx): string {
  return writeXml(scrivxFile.write(project));
}
