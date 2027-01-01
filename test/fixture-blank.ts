/**
 * The blank project that the fixtures start from, and the compile format that their formats start
 * from. scriv-tools makes both from the values here: the lists, the styles and the settings of a
 * blank project of Scrivener 3's, so a compile of a fixture reads what Scrivener's own compile read.
 */
import { compileXml } from '../src/compile/compile-xml.ts';
import type { Scrformat } from '../src/compile/scrformat.ts';
import type { FormatStyleModel } from '../src/compile/scrformat-layouts.ts';
import { layoutFormatting, separators } from '../src/compile/new-format-model.ts';
import { headingMarkers, sampleOf, tabStops } from '../src/document/sample-look.ts';
import type { SampleLook } from '../src/document/sample-look.ts';
import { githubFormat } from '../src/project/blank/blank-formats.ts';
import { projectStyles } from '../src/project/blank/blank-styles.ts';
import type { StyleValues } from '../src/project/blank/blank-styles.ts';
import { blankTemplate } from '../src/project/blank/blank-template.ts';
import { textBytes, utf8Text } from '../src/project/files.ts';
import { derivedIds } from '../src/project/project-ids.ts';
import { writeStyles } from '../src/project/project-styles.ts';
import type { StyleType } from '../src/project/project-styles.ts';
import { uiStateFile } from '../src/project/ui-state.ts';
import { newUnread } from '../src/xml/xml-codec.ts';
import { writeXml } from '../src/xml/xml-write.ts';
import { parseXml } from '../src/xml/xml.ts';

/** The name of the blank project, which its project file and its compile's title take. */
export const BLANK_NAME = 'blank-scriv-doc';

const ARIAL = 'ArialMT';
const HELVETICA = 'Helvetica';
/** The size of the project's text, and of a block set apart from it, in points. */
const TEXT = 14.7;
const BLOCK = 12.7;
const MARKERS = 12;

const TYPED_TABS = tabStops(560, 560, 12);
const BLOCK_TABS = tabStops(720, 360, 3);
const CODE: SampleLook = {
  font: 'Menlo-Regular',
  size: 11,
  paragraph: { tabs: tabStops(720, 360, 5), leftIndent: 720 },
};

const headingStyle = (level: number, size: number): StyleValues => ({
  name: `Heading ${level}`,
  type: 'Para+Char',
  fontChange: 'Size',
  look: {
    font: 'Arial-BoldMT',
    size,
    bold: true,
    paragraph: { tabs: TYPED_TABS, spaceBefore: 294 },
    markers: headingMarkers(level, HELVETICA, MARKERS),
  },
});

/** The styles, in the order that the project lists them. */
const STYLES: readonly StyleValues[] = [
  {
    name: 'Title',
    type: 'Para+Char',
    fontChange: 'Size',
    look: {
      font: ARIAL,
      size: 28,
      paragraph: { tabs: TYPED_TABS, spaceBefore: 294 },
      markers: { open: '<$ScrKeepWithNext>', close: '', font: ARIAL, size: 28 },
    },
  },
  headingStyle(1, 18),
  headingStyle(2, TEXT),
  {
    name: 'Centered Text',
    type: 'Para',
    look: { font: ARIAL, size: TEXT, paragraph: { defaultTab: 720, alignment: 'center' } },
  },
  {
    name: 'Block Quote',
    type: 'Para',
    fontChange: 'Size',
    look: {
      font: ARIAL,
      size: BLOCK,
      paragraph: { tabs: BLOCK_TABS, leftIndent: 720, spaceBefore: 240, spaceAfter: 240 },
    },
  },
  {
    name: 'Attribution',
    type: 'Para',
    fontChange: 'Size',
    look: {
      font: ARIAL,
      size: BLOCK,
      paragraph: { tabs: BLOCK_TABS, leftIndent: 720, spaceAfter: 240, alignment: 'right' },
    },
  },
  { name: 'Code Block', type: 'Para+Char', fontChange: 'Face+Size', look: CODE, goesOn: true },
  {
    name: 'Verse',
    type: 'Para',
    fontChange: 'Size',
    look: { font: ARIAL, size: BLOCK, paragraph: { alignment: 'center' } },
    goesOn: true,
  },
  { name: 'Code Span', type: 'Char', fontChange: 'Face+Size', look: CODE },
  {
    name: 'Caption',
    type: 'Para',
    fontChange: 'Size',
    look: {
      font: ARIAL,
      size: TEXT,
      paragraph: { tabs: TYPED_TABS, spaceAfter: 180, alignment: 'center' },
    },
  },
  {
    name: 'Emphasis',
    type: 'Char',
    look: { font: 'Arial-ItalicMT', size: TEXT, italic: true, paragraph: { defaultTab: 720 } },
  },
];

/** The files of a new project that the blank project takes as they are. */
const KEPT = ['Files/Data/docs.checksum', 'Files/version.txt', 'Settings/ui.plist'];

/** The state of the project's window. */
const WINDOW = 'Settings/ui-common.xml';

/** The window's state of a new project, with no item selected in the binder. */
function blankWindow(files: ReadonlyMap<string, Uint8Array>): string {
  const state = uiStateFile.read(
    parseXml(utf8Text(files.get(WINDOW)!).text, uiStateFile.name)!,
    newUnread(),
  );
  delete state.binder!.selection;
  return writeXml(uiStateFile.write(state));
}

/** The compile settings: those of a new project, for a print with no format of the project's own. */
function blankSettings(files: ReadonlyMap<string, Uint8Array>): string {
  const text = utf8Text(files.get('Settings/compile.xml')!).text;
  const settings = compileXml.read(parseXml(text, compileXml.name)!, newUnread());
  const { options, metadata } = settings.projectSettings;
  delete options.convertLinksToMmd;
  Object.assign(metadata!, {
    projectTitle: BLANK_NAME,
    abbreviatedTitle: BLANK_NAME,
    mmd: metadata!.fountainTitlePage,
  });
  settings.currentFileType = 'Print';
  settings.formats = settings.formats.slice(0, 1);
  settings.lastUsedFormats = {};
  return writeXml(compileXml.write(settings));
}

/** The files of the blank project, by their paths inside it. */
export function blankFiles(): Map<string, Uint8Array> {
  const { files, name } = blankTemplate();
  const styles = projectStyles(STYLES, derivedIds('fixtures blank project'));
  const unsupported = { scrivx: newUnread(), styles: newUnread(), compileSettings: newUnread() };
  return new Map([
    [`${BLANK_NAME}.scrivx`, files.get(`${name}.scrivx`)!],
    ...KEPT.map((file) => [file, files.get(file)!] as const),
    ['Files/styles.xml', textBytes(writeStyles({ styles, unsupported }))],
    ['Settings/compile.xml', textBytes(blankSettings(files))],
    [WINDOW, textBytes(blankWindow(files))],
  ]);
}

const MARKUP: SampleLook = { font: 'Menlo-Regular', size: MARKERS };
const LAYOUT_TEXT: SampleLook = {
  font: HELVETICA,
  size: MARKERS,
  paragraph: { tabs: TYPED_TABS },
};

/** The base format's styles, with what each writes around its text. */
const FORMAT_STYLES: readonly [string, StyleType, string?, string?][] = [
  ['Addition', 'Char', '{++', '++}'],
  ['Deletion', 'Char', '{--', '--}'],
  ['Highlight', 'Char', '{==', '==}'],
  ['Block Quote', 'Para'],
  ['Code Block', 'Para+Char'],
  ['Caption', 'Para'],
  ['Code Span', 'Char'],
];

/** The system's own font, which the format names for the parts of a script that it never writes. */
const SYSTEM = { size: MARKERS, name: '.AppleSystemUIFont' };

const LAYOUTS = [
  { name: 'Heading', include: { titles: true } },
  { name: 'Text Section with Heading', include: { titles: true, text: true } },
  { name: 'Text Section', include: { text: true } },
];

/**
 * The format that each fixture's formats start from: the settings of Scrivener's Basic
 * MultiMarkdown, with an empty line between two sections.
 *
 * @param name - The format's name.
 * @param id - The format's ID.
 * @param seed - What the IDs of its layouts and styles come from.
 */
export function baseFormat(name: string, id: string, seed: string): Scrformat {
  const ids = derivedIds(seed);
  const format: Scrformat = githubFormat(name, ids);
  const styleId = (style: string) => ids(`style ${style}`);
  const { usePandocSyntax: _, ...mmd } = format.mmd!;
  return {
    ...format,
    id,
    separatorSettings: {
      ...format.separatorSettings,
      font: { size: TEXT, override: false, name: ARIAL },
    },
    sectionLayouts: LAYOUTS.map((layout) => ({
      ...layout,
      id: ids(`layout ${layout.name}`),
      blankLineSeparator: { skipStyles: true, text: '' },
      formatting: layoutFormatting({
        title: LAYOUT_TEXT,
        text: LAYOUT_TEXT,
        subtitles: LAYOUT_TEXT,
      }),
      separators: { useDefault: true, ...separators('Single') },
    })),
    styles: FORMAT_STYLES.map(([style, type, prefix, suffix]): FormatStyleModel => ({
      name: style,
      id: styleId(style),
      type,
      format: sampleOf(MARKUP),
      ...(prefix === undefined ? {} : { prefix }),
      ...(suffix === undefined ? {} : { suffix }),
    })),
    transformations: {
      ...format.transformations!,
      plainTextConversion: { state: 'Off', conversion: 'Para' },
    },
    scriptFormats: { ...format.scriptFormats!, summaryFont: SYSTEM, scriptNoteFont: SYSTEM },
    ebook: { ...format.ebook!, baseFormat: sampleOf(LAYOUT_TEXT) },
    mmd: { ...mmd, codeBlockStyleId: styleId('Code Block'), addClosingHashesToTitles: true },
  };
}
