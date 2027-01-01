/** A binder item, as the `.scrivx` file holds it: its metadata, view settings and children. */
import { z } from 'zod';
import { idsOf } from '../project/project-ids.ts';
import type { NewFrom } from '../project/project-ids.ts';
import { dateStamp } from '../xml/dates.ts';
import {
  attribute,
  closedWhenEmpty,
  decimal,
  element,
  integer,
  list,
  mapField,
  optionalAttribute,
  optionalChild,
  optionalList,
  optionalTextChild,
  string,
  text,
  textChild,
  textElement,
  yesNo,
} from '../xml/xml-codec.ts';
import { listOf, oneOf, yesOnlyChild } from '../xml/xml-values.ts';
import type { Codec, Value } from '../xml/xml-codec.ts';

/**
 * A binder item's kind: the three top folders, a folder, a text document, an image, a PDF, a web
 * page, or other media.
 */
export type BinderItemType =
  | 'DraftFolder'
  | 'ResearchFolder'
  | 'TrashFolder'
  | 'Folder'
  | 'Text'
  | 'Image'
  | 'PDF'
  | 'WebArchive'
  | 'Other';

/**
 * The binder's own folders: every project has one of each, at the top of its binder, and none can
 * be moved or removed.
 */
export const BINDER_FOLDERS: ReadonlySet<BinderItemType> = new Set<BinderItemType>([
  'DraftFolder',
  'ResearchFolder',
  'TrashFolder',
]);

/** What the binder's rules read of an item: the model's, or the structure reported of it. */
export interface BinderNode<T> {
  /** Its title, which a person knows it by. */
  title?: string;
  /** What kind of item it is. */
  type: BinderItemType;
  /** The items beneath it. */
  children: T[];
}

/** A link from an item, or the project, to another item: its bookmarks. */
export interface Bookmark {
  /** The item it links to. Missing for a link out of the project. */
  binderId?: string;
  /** A web address the link goes to. */
  destination?: string;
  /** The bookmark's title, when it has one. `''` when not. */
  title: string;
}

/** The section type chosen for an item by hand, and the one for its subdocuments. */
export interface ItemSectionType {
  /** `''` when the item's own type follows the structure. */
  id: string;
  /** The section type its subdocuments take unless a person sets one by hand. */
  childDefault?: string;
}

/** An item's metadata. */
export interface ItemMetadata {
  /** Its section type, chosen by hand, or the structure's. */
  sectionType?: ItemSectionType;
  /** The ID of its label, from the project's Label List. */
  labelId?: string;
  /** The ID of its status, from the project's Status List. */
  statusId?: string;
  /** Whether the compile includes it. */
  includeInCompile: boolean;
  /** The selection in the item's notes: where it starts, and how long it is. */
  notesTextSelection?: number[];
  /** The file name of the custom icon the binder shows for it. */
  iconFileName?: string;
  /** A media item's file extension. */
  fileExtension?: string;
  /** Whether the item's index card shows an image in place of the text of its synopsis. */
  showSynopsisImage?: boolean;
  /** Custom metadata values, by field ID. */
  custom: Record<string, string>;
}

/** How Scrivener last showed a media item, and where a web page came from. */
export interface MediaSettings {
  /** The web address that a person imported the page from. */
  originalUrl?: string;
  /** The PDF page that Scrivener last showed, from 0. */
  currentPdfPage?: number;
}

/** A writing target. */
export interface Target {
  /** What the target counts: `Words`, `Characters` or another of Scrivener's choices. */
  type: string;
  /**
   * Whether Scrivener notifies when the text reaches the target. Scrivener for the Mac writes `No`,
   * and Scrivener for Windows leaves it unsaid.
   */
  notify?: boolean;
  /** Whether the progress bar goes on past the target, and shows how far over it the text is. */
  showOverrun?: boolean;
  /** The count to reach. */
  count: number;
}

/** How Scrivener last showed the item's text: its mode, the selection, and its target. */
export interface TextSettings {
  /** The mode that a person writes the text in: `Script`, or none for ordinary text. */
  textMode?: string;
  /** The selection: where it starts, and how long it is. */
  textSelection: number[];
  /** The item's own writing target. */
  target?: Target;
}

/** An index card placed by hand on a freeform corkboard. */
export interface IndexCard {
  /** Where the card is, as fractions of the corkboard. */
  position: number[];
  /** When a person last placed the card, as Scrivener stamps it. */
  timeStamp: string;
  /** The binder ID of the item the card stands for. */
  binderId: string;
}

/** How the item's corkboard lays out its cards. */
export interface CorkboardSettings {
  /** How Scrivener arranges the cards, such as in a grid or freeform, as Scrivener names it. */
  arrangement: string;
  /** Where cards on a freeform corkboard sit. */
  freeformDocuments?: IndexCard[];
}

/** How Scrivener last showed the item as a corkboard or outline. */
export interface CorkboardAndOutliner {
  /** The subdocuments last selected. */
  selectedSubdocumentIds?: string[];
  /** The subdocuments shown expanded in the outliner. */
  expandedIds?: string[];
  /** How the corkboard lays out its cards. */
  corkboard?: CorkboardSettings;
}

/** A binder item, from the `.scrivx` file. */
export interface BinderItem {
  /** Its binder ID, unique in the project. */
  id: string;
  /** What kind of item it is. */
  type: BinderItemType;
  /** The item's creation and last change, as Scrivener stores them: `2026-10-31 01:13:04 -0400`. */
  created: string;
  /** When it was last modified, in the form of `created`. */
  modified: string;
  /** The binder title. Missing when the item is untitled. */
  title?: string;
  /** How Scrivener shows the item's subdocuments when a person selects it. */
  groupMode?: string;
  /** Scrivener's `BinderSeparator` flag, kept as the `.scrivx` holds it. */
  binderSeparator?: boolean;
  /** Its label, status, section type, custom fields and the rest of its metadata. */
  metadata?: ItemMetadata;
  /** How Scrivener last showed a media item. */
  mediaSettings?: MediaSettings;
  /** How Scrivener last showed its text, with its mode and its writing target. */
  textSettings?: TextSettings;
  /** How Scrivener last showed it as a corkboard or outline. */
  corkboardAndOutliner?: CorkboardAndOutliner;
  /** The IDs of the item's keywords. */
  keywords: string[];
  /** Its bookmarks, as the Inspector lists them. */
  bookmarks: Bookmark[];
  /** The document template that new subdocuments come from. */
  defaultChildTemplateId?: string;
  /** The items under it, in binder order. */
  children: BinderItem[];
}

const BINDER_ITEM_TYPES: readonly BinderItemType[] = [
  'DraftFolder',
  'ResearchFolder',
  'TrashFolder',
  'Folder',
  'Text',
  'Image',
  'PDF',
  'WebArchive',
  'Other',
];

/** The kinds of item that keep a file of their own, and no text. */
const MEDIA_TYPES: ReadonlySet<BinderItemType> = new Set<BinderItemType>([
  'Image',
  'PDF',
  'WebArchive',
  'Other',
]);

/**
 * Whether an item of this kind keeps its text in `content.rtf`: an image, a PDF, a web page or other
 * media keeps a file of its own.
 *
 * @param type - The item's type.
 * @returns `false` for `Image`, `PDF`, `WebArchive` and `Other`, `true` for the rest.
 */
export const keepsText = (type: BinderItemType) => !MEDIA_TYPES.has(type);

/**
 * The metadata of an item that has none: not in the compile, and no values of its own. Each call
 * gives a new object, which the caller may change.
 */
export const emptyMetadata = (): ItemMetadata => ({ includeInCompile: false, custom: {} });

/** Binder IDs, written with commas between them. */
export const ids = listOf(string, ',');

export const bookmark = element<Bookmark>('Bookmark', {
  binderId: optionalAttribute('BinderUUID', string),
  destination: optionalAttribute('Destination', string),
  title: closedWhenEmpty(string),
});

const metadataItem = element<{ field: string; value: string }>('MetaDataItem', {
  field: textChild('FieldID', string),
  value: textChild('Value', string),
});

/**
 * Whether `extension` is a file extension's shape. The library finds an item's media file by its
 * extension, in the item's own folder, so one that holds a slash names no file.
 */
export const isFileExtension = (extension: string): boolean => !/[/\\]/u.test(extension);

/** A media item's file extension. One of another shape is unknown, as an ID of another is. */
const fileExtension: Value<string> = {
  read: (raw, unread) => {
    if (!isFileExtension(raw)) {
      unread.unknown.add(`the file extension "${raw}"`);
    }
    return raw;
  },
  write: (value) => value,
};

const metadata = element<ItemMetadata>('MetaData', {
  sectionType: optionalChild(
    element<ItemSectionType>('SectionType', {
      childDefault: optionalAttribute('ChildDefault', string),
      id: text(string),
    }),
  ),
  labelId: optionalTextChild('LabelID', string),
  statusId: optionalTextChild('StatusID', string),
  includeInCompile: yesOnlyChild('IncludeInCompile'),
  fileExtension: optionalTextChild('FileExtension', fileExtension),
  notesTextSelection: optionalTextChild('NotesTextSelection', listOf(integer, ',')),
  iconFileName: optionalTextChild('IconFileName', string),
  showSynopsisImage: optionalTextChild('ShowSynopsisImage', yesNo),
  custom: mapField(
    list('CustomMetaData', metadataItem),
    (items) => Object.fromEntries(items.map(({ field, value }) => [field, value])),
    (values) => Object.entries(values).map(([field, value]) => ({ field, value })),
  ),
});

const mediaSettings = element<MediaSettings>('MediaSettings', {
  originalUrl: optionalTextChild('OriginalURL', string),
  currentPdfPage: optionalTextChild('CurrentPDFPage', integer),
});

const textSettings = element<TextSettings>('TextSettings', {
  textMode: optionalTextChild('TextMode', string),
  textSelection: textChild('TextSelection', listOf(integer, ',')),
  target: optionalChild(
    element<Target>('Target', {
      type: attribute('Type', string),
      notify: optionalAttribute('Notify', yesNo),
      showOverrun: optionalAttribute('ShowOverrun', yesNo),
      count: text(integer),
    }),
  ),
});

const corkboardAndOutliner = element<CorkboardAndOutliner>('CorkboardAndOutliner', {
  selectedSubdocumentIds: optionalTextChild('SelectedSubdocumentUUIDs', ids),
  expandedIds: optionalList('OutlinerExpandedState', textElement('ItemID', string)),
  corkboard: optionalChild(
    element<CorkboardSettings>('CorkboardSettings', {
      arrangement: textChild('Arrangement', string),
      freeformDocuments: optionalList(
        'FreeformCorkboardDocuments',
        element<IndexCard>('IndexCardBinderUUID', {
          position: attribute('Position', listOf(decimal, ',')),
          timeStamp: attribute('TimeStamp', string),
          binderId: text(string),
        }),
      ),
    }),
  ),
});

/** A binder item ID's shape: letters, digits and hyphens. */
const ITEM_ID = /^[0-9A-Z-]+$/iu;

/**
 * Whether `id` has a binder item ID's shape: letters, digits and hyphens, as Scrivener's UUIDs are.
 * The library finds an item's files by its ID, so it builds a path only from an ID of that shape,
 * never from one that holds a slash or dots.
 */
export const isItemId = (id: string): boolean => ITEM_ID.test(id);

/** The schema of a binder item's ID, as {@link isItemId} reads its shape. */
export const itemIdSchema = z
  .string()
  .regex(ITEM_ID, "it takes a binder item's ID: letters, digits and hyphens");

/**
 * An item's ID. One of another shape is unknown, so the library can read the project but not
 * save it.
 */
const itemId: Value<string> = {
  read: (raw, unread) => {
    if (!isItemId(raw)) {
      unread.unknown.add(`the item ID "${raw}"`);
    }
    return raw;
  },
  write: (value) => value,
};

export const binderItem: Codec<BinderItem> = element<BinderItem>('BinderItem', {
  id: attribute('UUID', itemId),
  type: attribute('Type', oneOf('binder item type', BINDER_ITEM_TYPES, 'Other')),
  created: attribute('Created', string),
  modified: attribute('Modified', string),
  title: optionalTextChild('Title', string),
  groupMode: optionalTextChild('GroupMode', string),
  binderSeparator: optionalTextChild('BinderSeparator', yesNo),
  metadata: optionalChild(metadata),
  mediaSettings: optionalChild(mediaSettings),
  textSettings: optionalChild(textSettings),
  corkboardAndOutliner: optionalChild(corkboardAndOutliner),
  keywords: list('Keywords', textElement('KeywordID', string)),
  bookmarks: list('Bookmarks', bookmark),
  defaultChildTemplateId: optionalTextChild('DefaultChildTemplateUUID', string),
  // The read goes through the codec at its use, as this statement defines the codec.
  children: list('Children', {
    name: 'BinderItem',
    read: (found, unknown) => binderItem.read(found, unknown),
    write: (item) => binderItem.write(item),
  }),
});

/**
 * A new binder item, as Scrivener makes one: a fresh ID, created and modified now, included in
 * the compile, and a text's selection at its start. It is in no binder until placed.
 *
 * @param type - What kind of item.
 * @param title - Its title. Untitled if left out.
 * @param now - Its creation time.
 * @param newFrom - Where its ID and the zone of its dates come from. A random ID and this machine's
 *   zone by default.
 * @returns The new item.
 */
export function newBinderItem(
  type: BinderItemType,
  title?: string,
  now = new Date(),
  newFrom?: NewFrom,
): BinderItem {
  const stamp = dateStamp(now, newFrom?.offset);
  const item: BinderItem = {
    id: idsOf({ newFrom })(`item ${title}`),
    type,
    created: stamp,
    modified: stamp,
    metadata: { includeInCompile: true, custom: {} },
    keywords: [],
    bookmarks: [],
    children: [],
  };
  if (title !== undefined) {
    item.title = title;
  }
  if (!type.endsWith('Folder')) {
    item.textSettings = { textSelection: [0, 0] };
  }
  return item;
}
