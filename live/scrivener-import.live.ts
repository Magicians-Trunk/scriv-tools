/**
 * The list of ingest options against the Scrivener installed on this computer. It reads the labels
 * of the windows of an import and of a sync with a folder out of the app's interface files: the
 * import sheets, the Import and Sync tabs of the Preferences, and the settings of a folder sync.
 * The tests check the list against the ingest's code, so only this check shows what a new version
 * of Scrivener adds, renames or takes away in these windows.
 *
 * It must show, for each window: each label of a setting that the window shows is a label of an
 * option of the list that cites the window, or text of the window that sets nothing, and each label
 * of an option that cites the window is in the window.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { INGEST_OPTIONS } from '../src/markdown/ingest-options/ingest-options.ts';
import { SCRIVENER_WINDOWS } from '../src/markdown/ingest-options/scrivener-windows.ts';
import { nibOutletTexts, nibTexts } from './nib-archive.ts';
import type { NibText } from './nib-archive.ts';

/** The interface files of the installed Scrivener. */
const INTERFACE = '/Applications/Scrivener.app/Contents/Resources/Base.lproj';

/** The keys under which a control holds its text. */
const TEXT_KEYS = new Set(['NSContents']);

/** The buttons of a sheet, which set no option. */
const BUTTONS = ['OK', 'Cancel', 'Sync', 'Clear', 'Choose...', 'Import and Merge', 'Import Only'];

/** The headings of the groups of the Import tab, which set no option. */
const IMPORT_HEADINGS = ['Rich Text:', 'Plain Text:', 'HTML:', 'OPML:', 'Scapple:'];

/**
 * The text of the windows that sets no option: buttons, headings, the title of a radio button that
 * shows none, the buttons that choose a font, and the address and title of a web page to import.
 */
const WINDOW_TEXT = new Set([
  ...BUTTONS,
  ...IMPORT_HEADINGS,
  'Radio',
  'Button',
  'Address:',
  'Title:',
]);

/** Whether a text is a label of a setting: a checkbox's title, or a field's label, which ends in a colon. */
const isLabel = ({ className, text }: NibText) =>
  className === 'NSButtonCell' || (className === 'NSTextFieldCell' && text.trim().endsWith(':'));

/** The labels of the settings among some texts of a window, without the text that sets nothing. */
const labelsOf = (texts: readonly NibText[]) =>
  new Set(
    texts
      .filter(isLabel)
      .map(({ text }) => text.trim())
      .filter((text) => !WINDOW_TEXT.has(text)),
  );

/** The bytes of an interface file. */
const nib = (name: string) => fs.readFileSync(path.join(INTERFACE, `${name}.nib`));

/** The labels of the options of the list that cite one of some windows. */
const listedIn = (windows: readonly string[]) =>
  new Set(
    [...INGEST_OPTIONS.values()]
      .filter(({ sources }) => sources.some((source) => windows.includes(source)))
      .flatMap(({ labels = [] }) => labels),
  );

/** Each window, the windows of Scrivener that the list cites for it, and how to read its labels. */
const WINDOWS = [
  {
    window: 'the import sheets',
    cited: [
      SCRIVENER_WINDOWS.importAndSplit,
      SCRIVENER_WINDOWS.screenplay,
      SCRIVENER_WINDOWS.scrivenerProject,
    ],
    read: () => nibTexts(nib('ImportSheets'), TEXT_KEYS),
  },
  {
    window: 'the Import tab of the Preferences',
    cited: [SCRIVENER_WINDOWS.importTab],
    read: () => nibOutletTexts(nib('Preferences'), 'importView', TEXT_KEYS),
  },
  {
    window: 'the Sync tab of the Preferences',
    cited: [SCRIVENER_WINDOWS.syncTab],
    read: () => nibOutletTexts(nib('Preferences'), 'syncView', TEXT_KEYS),
  },
  {
    window: 'the settings of a sync with an external folder',
    cited: [SCRIVENER_WINDOWS.folderSync],
    read: () => nibTexts(nib('SyncWithFolder'), TEXT_KEYS),
  },
];

describe('the list of ingest options against the installed Scrivener', () => {
  it.each(WINDOWS)('names each label of a setting of $window', ({ cited, read }) => {
    const listed = listedIn(cited);
    expect([...labelsOf(read())].filter((label) => !listed.has(label))).toEqual([]);
  });

  it.each(WINDOWS)('gives no label that $window does not show', ({ cited, read }) => {
    const shown = labelsOf(read());
    expect([...listedIn(cited)].filter((label) => !shown.has(label))).toEqual([]);
  });
});
