/**
 * Scrivener's options of a file import: the Import tab of the Sharing pane of its Preferences, the
 * dialogs of File > Import, and where an import goes. The labels are those of the windows of
 * Scrivener 3.5.2.
 */
import { NOT_PROVEN } from '../../compile/register/setting-entry.ts';
import { noEffect, notProven, notTaken, OFF, ON, SWITCH, taken } from './ingest-option.ts';
import { SCRIVENER_WINDOWS } from './scrivener-windows.ts';
import type {
  IngestOption,
  IngestOptionEntries,
  IngestOptionPlace,
  IngestOptionState,
} from './ingest-option.ts';

/** The window of Scrivener that shows the options of the Import tab. */
const PREFERENCES = SCRIVENER_WINDOWS.importTab;

/** The window of Scrivener that shows the options of Import and Split. */
const IMPORT_AND_SPLIT = SCRIVENER_WINDOWS.importAndSplit;

/** Why an option of a word processing file changes no ingest. */
const WORD_PROCESSING =
  'It changes only the import of a word processing file, and the ingest reads only Markdown and MDX files.';

/** Why an option of a web page changes no ingest. */
const WEB_PAGES =
  'It changes only the import of a web page or a WebArchive, and the ingest reads only Markdown and MDX files.';

/** Why an option of an outline file changes no ingest. */
const OPML_FILES =
  'It changes only the import of an OPML file, and the ingest reads only Markdown and MDX files.';

/** Why an option of a script changes no ingest. */
const SCRIPTS =
  'It changes only the import of a Final Draft or Fountain script, and the ingest reads only Markdown and MDX files.';

/** What a switch of Scrivener's windows has beside its place, its group and its label. */
interface SwitchFacts {
  /** Its default: `ON`, `OFF` or `NOT_PROVEN`. */
  default: string;
  /** What it changes in an import, as a sentence. */
  changes: string;
  /** Where the list found it. */
  sources: readonly string[];
  /** What the ingest does with it. */
  state: IngestOptionState;
}

/**
 * A switch of Scrivener's windows, named by its label.
 *
 * @param place - Where it lives.
 * @param group - The heading that it sits under in the window.
 * @param label - The label of its checkbox, which is its name too.
 * @param facts - Its default, what it changes, its sources and its state.
 * @returns The option.
 */
function scrivenerSwitch(
  place: IngestOptionPlace,
  group: string,
  label: string,
  facts: SwitchFacts,
): IngestOption {
  return { name: label, place, group, labels: [label], values: SWITCH, ...facts };
}

/**
 * A switch of the Rich Text group of the Import tab, which is off by default.
 *
 * @param label - The label of its checkbox, which is its name too.
 * @param changes - What it changes in an import, as a sentence.
 * @param state - What the ingest does with it: by default, it changes only a word processing file.
 * @returns The option.
 */
const richTextSwitch = (
  label: string,
  changes: string,
  state: IngestOptionState = noEffect(WORD_PROCESSING),
): IngestOption =>
  scrivenerSwitch('preferences', 'Rich Text', label, {
    default: OFF,
    changes,
    sources: ['L&L manual B.8.1, Rich Text', PREFERENCES],
    state,
  });

/**
 * A switch of the OPML group of the Import tab, whose default no source gives.
 *
 * @param label - The label of its checkbox, which is its name too.
 * @param changes - What it changes in an import, as a sentence.
 * @param manual - The passages of the manual that describe it.
 * @returns The option.
 */
const opmlSwitch = (label: string, changes: string, manual: readonly string[]): IngestOption =>
  scrivenerSwitch('preferences', 'OPML', label, {
    default: NOT_PROVEN,
    changes,
    sources: [...manual, PREFERENCES],
    state: noEffect(OPML_FILES),
  });

/** The radio button of Import and Split that splits a file by a separator. */
const BY_SEPARATORS = 'Split into sections by finding separators in the text';

/**
 * The choice of Import and Split between the structure of a file and its separators, whose default
 * is the structure.
 *
 * @param name - Its name.
 * @param group - The kind of file that it splits, as the manual heads it.
 * @param byStructure - The label of the radio button that splits by the structure.
 * @param facts - What it changes, its sources and its state.
 * @returns The option.
 */
function splitChoice(
  name: string,
  group: string,
  byStructure: string,
  facts: Omit<SwitchFacts, 'default'>,
): IngestOption {
  const choices = [byStructure, BY_SEPARATORS];
  return {
    name,
    place: 'import-dialog',
    group,
    labels: choices,
    values: { kind: 'choice', choices },
    default: byStructure,
    ...facts,
  };
}

export const scrivenerImport = {
  'comments-inline': richTextSwitch(
    'Import comments as inline annotations',
    'The comments of an imported file come in as inline annotations, in place of linked comments.',
  ),
  'footnotes-inline': richTextSwitch(
    'Import footnotes and endnotes as inline footnotes',
    'The footnotes and endnotes of an imported file come in as inline footnotes, in place of linked footnotes.',
    notProven(
      'No source says whether it changes a Markdown file that Convert Markdown turns into rich text.',
    ),
  ),
  'ignore-stylesheet': scrivenerSwitch(
    'preferences',
    'Rich Text',
    'Ignore stylesheet information in imported documents',
    {
      default: NOT_PROVEN,
      changes:
        'Imported or pasted rich text keeps its formatting, and loses the styles that the formatting came from.',
      sources: ['L&L manual B.8.1, Rich Text', PREFERENCES],
      state: noEffect(
        'It changes only the import and the paste of rich text, and the ingest reads only Markdown and MDX files.',
      ),
    },
  ),
  'match-pasted-styles': scrivenerSwitch(
    'preferences',
    'Rich Text',
    'Update styles in pasted text to match destination styles',
    {
      default: ON,
      changes:
        'Text pasted from another project takes the formatting of the styles of the same names in this project.',
      sources: ['L&L manual B.8.1, Rich Text', PREFERENCES],
      state: noEffect('It changes only a paste from another project, not an import.'),
    },
  ),
  'plain-text-font': {
    name: 'Imported plain text files use font',
    place: 'preferences',
    group: 'Plain Text',
    labels: ['Imported plain text files use font:'],
    values: SWITCH,
    default: OFF,
    changes:
      'An imported plain text file, such as a Markdown file, takes the font that the option names, in place of the default formatting.',
    sources: ['L&L manual B.8.1, Plain Text', PREFERENCES],
    state: notTaken(
      'The ingest takes no font for a file. Each paragraph takes the style that a rule, the compile format or the mapping gives it.',
    ),
  },
  'plain-text-formats': {
    name: 'Plain text import formats',
    place: 'preferences',
    group: 'Plain Text',
    labels: ['Plain text import formats:'],
    values: {
      kind: 'text',
      what: 'A list of file extensions, each without its dot.',
    },
    default:
      'log, markdown, md, mmd, tex and xml. A file whose name ends in .txt, or has no extension, is plain text too.',
    changes: 'A file whose extension is on the list comes in as editable plain text.',
    sources: [
      'L&L manual 9.1.1, Supported File Formats',
      'L&L manual B.8.1, Plain Text',
      PREFERENCES,
    ],
    state: notTaken(
      'The ingest takes each file whose name ends in .md or .mdx, and leaves out each other file of the folder.',
    ),
  },
  'convert-html': {
    name: 'Convert HTML files to',
    place: 'preferences',
    group: 'HTML',
    labels: ['Convert HTML files to:'],
    values: { kind: 'choice', choices: ['WebArchives', 'Text'] },
    default: NOT_PROVEN,
    changes: 'An imported HTML file comes in as a WebArchive, or as editable text.',
    sources: ['L&L manual B.8.1, HTML', PREFERENCES],
    state: noEffect(WEB_PAGES),
  },
  'convert-web-archives': scrivenerSwitch(
    'preferences',
    'HTML',
    'Convert imported WebArchives and web pages to text',
    {
      default: OFF,
      changes: 'An imported web page or WebArchive comes in as editable text.',
      sources: [
        'L&L manual 9.1.2, Web Page',
        'L&L manual B.8.1, HTML',
        SCRIVENER_WINDOWS.webPage,
        PREFERENCES,
      ],
      state: noEffect(WEB_PAGES),
    },
  ),
  'opml-main-text': opmlSwitch(
    'Import outline into main text',
    'The headings of an OPML outline come in as the main text of its items, which have no titles.',
    ['L&L manual 9.1.4, OPML and Outline Files', 'L&L manual B.8.1, OPML'],
  ),
  'opml-notes': {
    name: 'Import notes into',
    place: 'preferences',
    group: 'OPML',
    labels: ['Import notes into:'],
    values: { kind: 'choice', choices: ['Main Text', 'Synopsis', 'Notes'] },
    default: NOT_PROVEN,
    changes: 'The notes of an OPML outline come in as the main text, the synopsis or the notes.',
    sources: ['L&L manual 9.1.4, OPML and Outline Files', 'L&L manual B.8.1, OPML', PREFERENCES],
    state: noEffect(OPML_FILES),
  },
  'opml-folder': opmlSwitch(
    'Create folder to hold imported OPML items',
    'The items of an OPML outline come in inside a new folder.',
    ['L&L manual B.8.1, OPML'],
  ),
  'scapple-titles': scrivenerSwitch(
    'preferences',
    'Scapple',
    'Import first lines of notes as titles only',
    {
      default: NOT_PROVEN,
      changes:
        'The first line of a Scapple note becomes the title of its item, and leaves the main text.',
      sources: [
        'L&L manual 9.1.7, From Scapple Documents',
        'L&L manual B.8.1, Scapple',
        PREFERENCES,
      ],
      state: noEffect(
        'It changes only the drag of Scapple notes, and the ingest reads only Markdown and MDX files.',
      ),
    },
  ),
  'markdown-split': splitChoice(
    'How a Markdown file splits',
    'Markdown Files',
    'Split and structure using Markdown headings in the text',
    {
      changes:
        'Each hash heading starts an item, nested by its level, or each line that starts with the separator starts one. A metadata block at the start becomes the first item.',
      sources: [
        'L&L manual 9.1.6, Markdown Files',
        'L&L manual 9.1.6, Split by Separator',
        IMPORT_AND_SPLIT,
      ],
      state: notTaken(
        'The ingest splits each file where the separators and the layouts of the compile format start a section, with the format run in reverse.',
      ),
    },
  ),
  'split-separator': {
    name: 'Sections are separated by',
    place: 'import-dialog',
    group: 'Split by Separator',
    labels: ['Sections are separated by:'],
    values: { kind: 'text', what: 'The text at the start of each line that splits the file.' },
    default: NOT_PROVEN,
    changes:
      'Each line that starts with the text splits the file there and goes, and the rest of the line, or the next line, titles the next item.',
    sources: ['L&L manual 9.1.6, Split by Separator', IMPORT_AND_SPLIT],
    state: notTaken(
      'The ingest finds the separators that the layouts of the compile format write, and keeps no separator of its own.',
    ),
  },
  'convert-markdown': scrivenerSwitch('import-dialog', 'Markdown Files', 'Convert Markdown', {
    default: NOT_PROVEN,
    changes:
      'MultiMarkdown converts the file to rich text through HTML, which takes the marks out. Off, the Markdown comes in as plain text with its marks.',
    sources: ['L&L manual 9.1.6, Markdown Files', IMPORT_AND_SPLIT],
    state: notTaken(
      'The ingest always takes the marks out, and gives each construct the style that a rule, the compile format or the mapping gives it. A construct that no style fits comes in as raw markup.',
    ),
  }),
  'outline-split': splitChoice(
    'How a word processing file splits',
    'Word Processing Files with Stylesheets',
    "Split using the document's outline structure",
    {
      changes:
        'Each heading style starts an item, nested by its level, or each separator starts one.',
      sources: ['L&L manual 9.1.6, Word Processing Files with Stylesheets', IMPORT_AND_SPLIT],
      state: noEffect(WORD_PROCESSING),
    },
  ),
  'remove-first-lines': scrivenerSwitch(
    'import-dialog',
    'Word Processing Files with Stylesheets',
    'Remove first lines of text when splitting by outline',
    {
      default: NOT_PROVEN,
      changes: 'The heading that starts each item titles it, and leaves its text.',
      sources: ['L&L manual 9.1.6, Word Processing Files with Stylesheets', IMPORT_AND_SPLIT],
      state: noEffect(WORD_PROCESSING),
    },
  ),
  'final-draft-separator': {
    name: 'Final Draft separator element',
    place: 'import-dialog',
    group: 'Final Draft and Fountain',
    labels: ['Final Draft separator element:'],
    values: {
      kind: 'choice',
      choices: [
        'Scene Heading',
        'General',
        'Action',
        'Character',
        'Parenthetical',
        'Dialogue',
        'Transition',
        'Cast list',
        'Act',
      ],
    },
    default: NOT_PROVEN,
    changes: 'Each element of the kind starts an item, as each scene heading does.',
    sources: ['L&L manual 9.1.6, Final Draft and Fountain', IMPORT_AND_SPLIT],
    state: noEffect(SCRIPTS),
  },
  'screenplay-scenes': scrivenerSwitch(
    'import-dialog',
    'Plain Text Formatted Screenplay',
    'Split into scenes',
    {
      default: NOT_PROVEN,
      changes: 'Each scene of a screenplay typed as plain text becomes an item of its own.',
      sources: ['L&L manual 9.1.3, Plain Text Formatted Screenplay', SCRIVENER_WINDOWS.screenplay],
      state: noEffect(
        'It changes only the import of a screenplay typed as plain text, and the ingest reads only Markdown and MDX files.',
      ),
    },
  ),
  'merge-backup': scrivenerSwitch(
    'import-dialog',
    'Scrivener Project',
    'Back up project before merging',
    {
      default: NOT_PROVEN,
      changes: 'A backup of the project comes before the merge of another version of it.',
      sources: ['L&L manual 9.1.5, Scrivener Project', SCRIVENER_WINDOWS.scrivenerProject],
      state: noEffect(
        'It changes only the import of a Scrivener project, and the ingest reads only Markdown and MDX files.',
      ),
    },
  ),
  destination: {
    name: 'Where the import goes',
    place: 'binder',
    group: 'File Import',
    values: { kind: 'text', what: 'An item of the binder.' },
    default: 'The item that the binder selects.',
    changes: 'The new items go into the binder at the item, by the rules for a new item.',
    sources: ['L&L manual 9.1, File Import'],
    state: taken('command/selector', 'source/destination'),
  },
} as const satisfies IngestOptionEntries;
