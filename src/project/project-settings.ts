/** The small settings files beside a project: its preferences, favourites, template and sync. */
import { rtfText } from '../document/document.ts';
import {
  attribute,
  child,
  closedWhenEmpty,
  element,
  integer,
  list,
  optionalAttribute,
  optionalChild,
  optionalTextChild,
  repeated,
  string,
  text,
  textChild,
  yesNo,
} from '../xml/xml-codec.ts';

const version = attribute('Version', string);

/** `Settings/projectpreferences.xml`: the formatting a project keeps for itself. */
export const preferencesFile = element('ProjectPreferences', {
  /** The file's format version, as Scrivener wrote it. */
  version,
  /** Whether new text takes this project's formatting rather than the app's. */
  useProjectPreferences: optionalTextChild('UseProjectPreferences', yesNo),
  /** The formatting new text takes, as RTF. */
  textFormat: optionalTextChild('TextFormatRTFData', rtfText, true),
  /** Whether footnotes take a font of their own. */
  useCustomFootnotesFont: optionalTextChild('UseCustomFootnotesFont', yesNo),
  /** The font footnotes take. */
  footnotesFont: optionalChild(
    element('FootnotesFont', {
      /** Its size in points. */
      size: attribute('Size', string),
      /** Its name, such as `Courier`. */
      name: text(string),
    }),
  ),
  /** The mark a footnote shows in the text. */
  footnoteMarker: optionalChild(
    element('FootnoteMarker', {
      /** Whether the mark is used. */
      useMarker: attribute('UseMarker', yesNo),
      /** The mark itself. */
      marker: text(string),
    }),
  ),
});

/** An item a menu offers, and how the person used it. */
const favourite = element('UUID', {
  /** How many times the person used it. */
  used: optionalAttribute('Used', integer),
  /** When the person last used it. */
  date: attribute('Date', string),
  /** The item's ID. */
  item: text(string),
});

/** The recent and most used items of one menu. */
const favourites = (name: string) =>
  element(name, {
    /** The items used last, newest first. */
    recent: list('Recent', favourite),
    /** The items used most. */
    popular: list('Popular', favourite),
  });

/** `Settings/favorites.xml`: what the "Move To" and "Append" menus put first. */
export const favoritesFile = element('Favorites', {
  /** The file's format version, as Scrivener wrote it. */
  version,
  /** The "Move To" menu's favourites. */
  moveTo: optionalChild(favourites('MoveTo')),
  /** The "Append" menu's favourites. */
  append: optionalChild(favourites('Append')),
});

/** `Settings/templateinfo.xml`: what a project made as a template says of itself. */
export const templateFields = {
  /** The file's format version, as Scrivener wrote it. */
  version,
  /** The template's name, as the template chooser shows it. */
  title: textChild('Title', string),
  /** `Custom` names a custom category, with Miscellaneous as the text. */
  category: child(
    element('Category', {
      /** The custom category's name. */
      custom: optionalAttribute('Custom', string),
      /** The category, such as `Fiction`. */
      name: text(string),
    }),
  ),
  /** A preset icon's name, when the icon is not an image of the template's own. */
  imageName: optionalTextChild('ImageName', string),
  /** `Yes` when a project made from the template takes its styles. Left out otherwise. */
  includeStyles: optionalTextChild('IncludeStyles', yesNo),
  /** The template's own icon image. */
  customImage: optionalChild(
    element('CustomImageData', {
      /** The image's encoding: `Base64`. */
      type: attribute('Type', string),
      /** The image, encoded as its type says. */
      data: text(string),
    }),
  ),
};

export const templateInfoFile = element('TemplateSettings', templateFields);

/** A setting written with its type: `Bool`, `String` or `Int`. */
const synced = (name: string) =>
  element(name, {
    /** The setting's type: `Bool`, `String` or `Int`. */
    type: attribute('Type', string),
    /** The setting's value, as written. */
    value: closedWhenEmpty(string),
  });

const syncSetting = (name: string) => optionalChild(synced(name));

/** `Settings/User/folder-sync.settings`: Sync with External Folder. */
export const folderSyncFile = element('FolderSyncSettings', {
  /** The file's format version, as Scrivener wrote it. */
  version,
  /** Whether only the documents in a chosen collection sync. */
  syncsOnlyDocumentsInCollection: syncSetting('syncsOnlyDocumentsInCollection'),
  /** Whether a document takes a snapshot before a sync changes it. */
  takesSnapshots: syncSetting('takesSnapshots'),
  /** The extension of the draft's plain text files, such as `txt`. */
  draftPlainTextExtension: syncSetting('draftPlainTextExtension'),
  /** The folder's path relative to the project. */
  folderRelPath: syncSetting('folderRelPath'),
  /** The format that the sync writes the draft's files in. */
  draftFileFormat: syncSetting('draftFileFormat'),
  /** Whether plain text files put an empty line between paragraphs. */
  plainTextAddsParagraphPadding: syncSetting('plainTextAddsParagraphPadding'),
  /** Whether the choice of where new files go lists only folders. */
  importShowsContainersOnly: syncSetting('importShowsContainersOnly'),
  /** Whether file names start with a number, so they sort in binder order. */
  usesFileNumbering: syncSetting('usesFileNumbering'),
  /** The folder's full path. */
  folderPath: syncSetting('folderPath'),
  /** Whether the sync is on. */
  enabled: syncSetting('enabled'),
  /** Whether the project syncs when it opens and closes. */
  automaticallyCheckForChanges: syncSetting('automaticallyCheckForChanges'),
  /** The ID of the folder that new files go into. */
  importDestinationUUID: syncSetting('importDestinationUUID'),
  /** Whether the draft syncs. */
  syncsDraftFolder: syncSetting('syncsDraftFolder'),
  /** Whether text outside the draft syncs. */
  syncsOtherTextFiles: syncSetting('syncsOtherTextFiles'),
  /** The format that the sync writes files outside the draft in. */
  otherFileFormat: syncSetting('otherFileFormat'),
  /** The extension of plain text files outside the draft. */
  otherPlainTextExtension: syncSetting('otherPlainTextExtension'),
});

/** A day's writing: words and characters in the draft and elsewhere, and draft totals. */
const day = element('Day', {
  /** Words written in the draft. */
  dwc: optionalAttribute('dwc', integer),
  /** Characters written in the draft. */
  dcc: optionalAttribute('dcc', integer),
  /** The draft's word count at the end of the day. */
  dtwc: optionalAttribute('dtwc', integer),
  /** Words written outside the draft. */
  owc: optionalAttribute('owc', integer),
  /** Characters written outside the draft. */
  occ: optionalAttribute('occ', integer),
  /** The draft's character count at the end of the day. */
  dtcc: optionalAttribute('dtcc', integer),
  /** The day, as `YYYY-MM-DD`. */
  date: text(string),
});

/** `Files/writing.history`: the words written each day. */
export const writingHistoryFile = element('WritingHistory', {
  /** Each day, oldest first. */
  days: repeated(day),
});
