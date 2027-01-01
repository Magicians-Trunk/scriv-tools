/**
 * Scrivener's options of a sync with an external folder, which takes changed Markdown and plain
 * text files back into a project: the settings of File > Sync > with External Folder, and the Sync
 * tab of the Sharing pane of its Preferences. The labels are those of the windows of Scrivener
 * 3.5.2.
 */
import { NOT_PROVEN } from '../../compile/register/setting-entry.ts';
import { noEffect, notTaken, ON, SWITCH } from './ingest-option.ts';
import { SCRIVENER_WINDOWS } from './scrivener-windows.ts';
import type { IngestOption, IngestOptionEntries, IngestOptionState } from './ingest-option.ts';

/** The window of Scrivener that shows the settings of a sync with an external folder. */
const FOLDER_SYNC = SCRIVENER_WINDOWS.folderSync;

/** The window of Scrivener that shows the options of the Sync tab. */
const SYNC_TAB = SCRIVENER_WINDOWS.syncTab;

/** The passage of the manual that names where the settings of a sync are. */
const SYNC_SETTINGS = 'L&L manual 14.3.4, Folder Sync Settings';

/** The formats of the files of a sync folder, as the window lists them. */
const SYNC_FORMATS = ['Plain Text', 'Rich Text (RTF)', 'Final Draft (FDX)', 'Fountain'];

/** Why a format of the files of a sync folder is not taken. */
const MARKDOWN_ONLY =
  'The ingest reads each Markdown and MDX file of the folder, and no file of another format.';

/** Why an option of the merge of mobile edits changes no ingest. */
const MOBILE = 'It changes only the merge of edits made in Scrivener for iOS.';

/**
 * A switch of the settings of a sync with an external folder.
 *
 * @param group - The heading that it sits under in the window.
 * @param label - The label of its checkbox.
 * @param facts - Its name where its label ends in a colon, its default, what it changes, the passage
 *   of the manual and its state.
 * @returns The option.
 */
function folderSwitch(
  group: string,
  label: string,
  facts: {
    name?: string;
    default: string;
    changes: string;
    manual: string;
    state: IngestOptionState;
  },
): IngestOption {
  const { name = label, manual, ...rest } = facts;
  return {
    name,
    place: 'folder-sync',
    group,
    labels: [label],
    values: SWITCH,
    ...rest,
    sources: [manual, FOLDER_SYNC],
  };
}

/**
 * A switch of the Options group of the settings of a sync with an external folder.
 *
 * @param label - The label of its checkbox.
 * @param defaultValue - Its default.
 * @param changes - What it changes in a sync, as a sentence.
 * @param state - What the ingest does with it.
 * @param name - Its name, where its label ends in a colon.
 * @returns The option.
 */
const optionSwitch = (
  label: string,
  defaultValue: string,
  changes: string,
  state: IngestOptionState,
  name = label,
): IngestOption =>
  folderSwitch('Options', label, {
    name,
    default: defaultValue,
    changes,
    state,
    manual: 'L&L manual 14.3.1, Options',
  });

/**
 * The format of the files of one subfolder of a sync folder.
 *
 * @param name - Its name.
 * @param label - The label of its menu.
 * @param files - The files that it sets, as a sentence part, such as `the Draft folder's files`.
 * @returns The option.
 */
const syncFormat = (name: string, label: string, files: string): IngestOption => ({
  name,
  place: 'folder-sync',
  group: 'Format',
  labels: [label],
  values: { kind: 'choice', choices: SYNC_FORMATS },
  default: NOT_PROVEN,
  changes: `The sync writes and reads ${files} in the format.`,
  sources: ['L&L manual 14.3.1, Format', FOLDER_SYNC],
  state: notTaken(MARKDOWN_ONLY),
});

/**
 * The extension of the plain text files of one subfolder of a sync folder.
 *
 * @param name - Its name.
 * @param files - The files that it names, as a sentence part, such as `the Draft folder's files`.
 * @returns The option.
 */
const syncExtension = (name: string, files: string): IngestOption => ({
  name,
  place: 'folder-sync',
  group: 'Format',
  labels: ['ext:'],
  values: { kind: 'text', what: 'A file extension, without its dot.' },
  default: 'txt',
  changes: `The sync writes and reads ${files} with the extension, such as md for Markdown.`,
  sources: ['L&L manual 14.3.1, Format', FOLDER_SYNC],
  state: notTaken('The ingest takes each file whose name ends in .md or .mdx.'),
});

/**
 * A switch of the Mobile Sync group of the Sync tab.
 *
 * @param label - The label of its checkbox, which is its name too.
 * @param changes - What it changes in a merge, as a sentence.
 * @returns The option.
 */
const mobileSwitch = (label: string, changes: string): IngestOption => ({
  name: label,
  place: 'preferences',
  group: 'Mobile Sync',
  labels: [label],
  values: SWITCH,
  default: NOT_PROVEN,
  changes,
  sources: ['L&L manual B.8.3, Mobile Sync', SYNC_TAB],
  state: noEffect(MOBILE),
});

export const scrivenerSync = {
  'sync-on': folderSwitch('Shared Folder', 'Sync files in this project with external folder:', {
    name: 'Sync files in this project with external folder',
    default: NOT_PROVEN,
    changes: 'The project syncs with the folder that the option names.',
    manual: 'L&L manual 14.3.1, Preparing the Folder',
    state: notTaken(
      'The ingest takes in the folder that the command or the Source step names, each time it runs, and keeps no link to it.',
    ),
  }),
  'sync-draft': optionSwitch(
    'Sync the contents of the Draft folder',
    ON,
    'The files of the Draft subfolder sync with the Draft folder, and a new file comes in at its end.',
    notTaken(
      'The ingest takes the files in under the item that the selector names, inside the Draft folder or out of it.',
    ),
  ),
  'sync-other': optionSwitch(
    'Sync all other text documents in the project',
    NOT_PROVEN,
    'The files of the Notes subfolder sync with the text items outside the Draft folder.',
    notTaken('The ingest takes each Markdown file of the folder in one way, wherever its item is.'),
  ),
  'sync-collection': optionSwitch(
    'Sync only documents in collection:',
    NOT_PROVEN,
    'Only the items of the collection that the option names sync.',
    notTaken(
      'The ingest takes each file of the folder that the Source step does not ignore, and reads no collection.',
    ),
    'Sync only documents in collection',
  ),
  'prefix-numbers': optionSwitch(
    'Prefix file names with numbers',
    ON,
    'The name of each file that the sync writes starts with the number of its place in the binder.',
    noEffect(
      'It changes only the names of the files that the sync writes, and the sync leaves the number out when it reads a name back.',
    ),
  ),
  'sync-snapshots': optionSwitch(
    'Take snapshots of affected documents before updating',
    ON,
    'The sync takes a snapshot of each item before it writes a changed file over its text.',
    notTaken(
      'The ingest always takes a snapshot of each text that it writes over, titled "Pre-Uncompile Overwrite".',
    ),
  ),
  'sync-on-open': optionSwitch(
    'Check external folder on project open and automatically sync on close',
    ON,
    'The project looks for changed files when it opens, and syncs with the folder when it closes.',
    notTaken('The ingest runs only when a person or a program starts it.'),
  ),
  'non-draft-destination': {
    name: 'Import new non-Draft items into',
    place: 'folder-sync',
    group: 'Import',
    labels: ['Import new non-Draft items into:'],
    values: { kind: 'text', what: 'A folder or a file group of the binder.' },
    default: 'The Research folder.',
    changes: 'A new file of the Notes subfolder comes in as an item of the folder.',
    sources: ['L&L manual 14.3.1, Import', FOLDER_SYNC],
    state: notTaken('A new item goes under the item that the selector names.'),
  },
  'containers-only': folderSwitch('Import', 'Only show containers in destination list', {
    default: ON,
    changes: 'The list of where new items go shows only folders and file groups.',
    manual: 'L&L manual 14.3.1, Import',
    state: noEffect('It changes only the list of the window, not where a new item goes.'),
  }),
  'draft-format': syncFormat(
    'Format for external Draft files',
    'Format for external Draft files:',
    "the Draft folder's files",
  ),
  'draft-extension': syncExtension('Extension of external Draft files', "the Draft folder's files"),
  'other-format': syncFormat(
    'Format for other external files',
    'Format for other external files:',
    'the other files',
  ),
  'other-extension': syncExtension('Extension of other external files', 'the other files'),
  'paragraph-spacing': folderSwitch(
    'Format',
    'Automatically convert plain text paragraph spacing',
    {
      default: NOT_PROVEN,
      changes:
        'The sync writes an empty line between the paragraphs of a plain text file, and takes it out when it reads the file back.',
      manual: 'L&L manual 14.3.1, Format',
      state: notTaken(
        'The ingest reads paragraphs as Markdown does, so an empty line ends a paragraph and a line break alone does not.',
      ),
    },
  ),
  'sync-remove-stylesheet': {
    name: 'Remove stylesheet information when syncing with a folder',
    place: 'preferences',
    group: 'External Folder Sync',
    labels: ['Remove stylesheet information when syncing with a folder'],
    values: SWITCH,
    default: NOT_PROVEN,
    changes: 'The text that a sync takes in from the folder loses its styles.',
    sources: ['L&L manual B.8.3, External Folder Sync', SYNC_SETTINGS, SYNC_TAB],
    state: notTaken(
      'The ingest gives each paragraph the style that a rule, the compile format or the mapping gives it.',
    ),
  },
  'sync-inline-notes': {
    name: 'Convert text inside (( )) and {{ }} to inline notes when syncing plain text',
    place: 'preferences',
    group: 'External Folder Sync',
    labels: ['Convert text inside (( )) and {{ }} to inline notes when syncing plain text'],
    values: SWITCH,
    default: NOT_PROVEN,
    changes:
      'Text inside (( )) in a plain text file comes in as an inline annotation, and text inside {{ }} as an inline footnote.',
    sources: ['L&L manual B.8.3, External Folder Sync', SYNC_SETTINGS, SYNC_TAB],
    state: notTaken('The ingest makes no inline note of text in such brackets.'),
  },
  'synced-collection': mobileSwitch(
    'Place documents affected by sync into a "Synced Documents" collection',
    'The items that a sync changes go into a collection named "Synced Documents".',
  ),
  'show-synced': mobileSwitch(
    'Automatically show the "Synced Documents" collection after a sync',
    'The binder shows the "Synced Documents" collection after a sync.',
  ),
  'mobile-snapshots': mobileSwitch(
    'Take snapshots before updating documents',
    'The merge takes a snapshot of each item before it changes its text.',
  ),
  'check-every': {
    name: 'Check for changes every',
    place: 'preferences',
    group: 'Mobile Sync',
    labels: ['Check for changes every:'],
    values: { kind: 'text', what: 'A period of time.' },
    default: NOT_PROVEN,
    changes: 'An open project looks for edits from Scrivener for iOS at each period.',
    sources: ['L&L manual B.8.3, Mobile Sync', SYNC_TAB],
    state: noEffect(MOBILE),
  },
} as const satisfies IngestOptionEntries;
