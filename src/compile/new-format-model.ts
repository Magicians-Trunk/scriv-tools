/**
 * The model of a new compile format, as Scrivener's New Format makes one: its eight layouts, a
 * clean slate with no style, and the settings that a compile starts from. Its script settings hold
 * no CSS, which only a script compiled to an ebook reads.
 */
import { sampleOf, tabStops } from '../document/sample-look.ts';
import type { SampleLook } from '../document/sample-look.ts';
import { COMMENT_FORMAT } from './design-options.ts';
import type { EbookSettings, FootnoteSettings, PageSettings } from './output-settings.ts';
import type { Scrformat } from './scrformat.ts';
import type {
  FontChoice,
  LayoutFormatting,
  LayoutInclude,
  SectionLayoutModel,
  Separator,
  SeparatorChoices,
} from './scrformat-layouts.ts';

const HELVETICA = 'Helvetica';

/** The distance between the tab stops of new text on a Mac, in twips, and how many there are. */
const TAB_STEP = 560;
const TAB_COUNT = 12;

/** The tab stops of new text on a Mac. */
export const NEW_TEXT_TABS = tabStops(TAB_STEP, TAB_STEP, TAB_COUNT);

/** The size of a format's own text, in points. */
const TEXT_SIZE = 14.7;

/** The size of the text around a title, in points. */
const AROUND_SIZE = 12;

const helvetica = (size = AROUND_SIZE): FontChoice => ({ size, name: HELVETICA });

export const NEW_TEXT: SampleLook = {
  font: 'ArialMT',
  size: TEXT_SIZE,
  paragraph: { tabs: NEW_TEXT_TABS },
};

/** The title of a chapter, centred with space around it, at a size. */
const chapterTitle = (size: number): SampleLook => ({
  font: HELVETICA,
  size,
  paragraph: { tabs: NEW_TEXT_TABS, spaceBefore: 720, spaceAfter: 720, alignment: 'center' },
  markers: { open: '<$Scr_H::1>', close: '<!$Scr_H::1>', font: HELVETICA, size: AROUND_SIZE },
});

/** The title of a section, bold above its text. */
const SECTION_TITLE: SampleLook = {
  font: 'Helvetica-Bold',
  bold: true,
  size: 20,
  paragraph: { tabs: NEW_TEXT_TABS, spaceBefore: 480, spaceAfter: 240 },
  markers: {
    open: '<$ScrKeepWithNext><$Scr_H::2>',
    close: '<!$Scr_H::2>',
    font: HELVETICA,
    size: AROUND_SIZE,
  },
};

/** The titles of a chapter's number and of a page. */
const NUMBER_TITLE = chapterTitle(48);
const PAGE_TITLE = chapterTitle(28);

/** The looks of a layout's parts, where the text's, the title's and the headings' differ. */
export interface LayoutLooks {
  /** The title. */
  title: SampleLook;
  /** The title's prefix and suffix. The title's by default. */
  aroundTitle?: SampleLook;
  /** The metadata and the synopsis, and the text and the notes where they have no look of their own. */
  text: SampleLook;
  /** The text and the notes. */
  body?: SampleLook;
  /** The headings above each part. */
  subtitles: SampleLook;
}

const sample = (look: SampleLook) => ({ document: sampleOf(look) });

/** A layout's formatting, with a sample in the look of each part. */
export function layoutFormatting({
  title,
  aroundTitle = title,
  text,
  body = text,
  subtitles,
}: LayoutLooks): LayoutFormatting {
  return {
    override: false,
    ebooksUseBaseFormatting: true,
    title: sample(title),
    titlePrefix: sample(aroundTitle),
    titleSuffix: sample(aroundTitle),
    metadata: sample(text),
    synopsis: sample(text),
    notes: sample(body),
    text: sample(body),
    subtitles: sample(subtitles),
    preserveUncommonAlignment: true,
    preserveTabsAndIndents: false,
  };
}

const separator = (type: string): Separator => ({ type, text: '' });

/** The separators before an item and between two, with none of its own after it. */
export const separators = (before: string, between = before): SeparatorChoices => ({
  before: separator(before),
  between: separator(between),
  afterOverride: { use: false, ...separator('Single') },
});

/** What sets one of the eight layouts apart. */
interface StockLayout {
  name: string;
  id: string;
  include?: LayoutInclude;
  /** Whether a chapter's number stands before the title. */
  numbered?: boolean;
  title?: SampleLook;
  separators: SeparatorChoices;
  /** Whether it takes its own separators, not the format's. */
  ownSeparators?: boolean;
}

const PAGE = 'PageBreak';

/** The eight layouts, in the order that Scrivener lists them, each with its fixed ID. */
const STOCK_LAYOUTS: readonly StockLayout[] = [
  {
    name: 'Chapter Number',
    id: 'CHAPTER-NUMBER',
    numbered: true,
    title: NUMBER_TITLE,
    separators: separators(PAGE),
  },
  {
    name: 'Chapter Number and Text',
    id: 'CHAPTER-NUMBER-AND-TEXT',
    include: { text: true },
    numbered: true,
    title: NUMBER_TITLE,
    separators: separators(PAGE),
    ownSeparators: true,
  },
  {
    name: 'New Page Heading',
    id: 'NEW-PAGE-HEADER',
    include: { titles: true },
    title: PAGE_TITLE,
    separators: separators(PAGE),
  },
  {
    name: 'New Page Heading and Text',
    id: 'NEW-PAGE-HEADER-WITH-TEXT',
    include: { titles: true, text: true },
    title: PAGE_TITLE,
    separators: separators(PAGE),
  },
  {
    name: 'Heading',
    id: 'HEADER',
    include: { titles: true },
    title: SECTION_TITLE,
    separators: separators('Single'),
  },
  {
    name: 'Text Section with Heading',
    id: 'TEXT-WITH-HEADER',
    include: { titles: true, text: true },
    title: SECTION_TITLE,
    separators: separators('Single'),
  },
  {
    name: 'Text Section',
    id: 'TEXT-SECTION',
    include: { text: true },
    separators: separators('Single', 'Double'),
  },
  {
    name: 'New Page',
    id: 'NEW-PAGE',
    include: { text: true },
    separators: separators(PAGE),
    ownSeparators: true,
  },
];

/** One of the eight layouts, as a format holds it. */
const stockLayout = ({
  name,
  id,
  include,
  numbered,
  title = NEW_TEXT,
  separators: held,
  ownSeparators,
}: StockLayout): SectionLayoutModel => ({
  name,
  id,
  ...(include ? { include } : {}),
  rtfBookmark: true,
  blankLineSeparator: { skipStyles: true, text: '' },
  ...(numbered ? { titles: { prefix: { text: '<$n>' } } } : {}),
  formatting: layoutFormatting({
    title,
    text: NEW_TEXT,
    subtitles: { ...NEW_TEXT, font: 'Arial-ItalicMT', italic: true },
  }),
  separators: { ...(ownSeparators ? {} : { useDefault: true }), ...held },
});

/** US Letter's width and height, in points. */
const PAPER_WIDTH = 612;
const PAPER_HEIGHT = 792;

/** The dark green of a link inside a PDF: red, green and blue, each from 0 to 1. */
const LINK_RED = 0.042785;
const LINK_GREEN = 0.325751;
const LINK_BLUE = 0.003135;

/** The page that a new format prints on: US Letter, in points, with its margins. */
export const newPrintSettings = () => ({
  paperSize: [PAPER_WIDTH, PAPER_HEIGHT],
  leftMargin: 72,
  rightMargin: 72,
  topMargin: 90,
  bottomMargin: 90,
  paperType: 'na-letter',
  orientation: 'Portrait',
  horizontalPagination: 'Clip',
  verticalPagination: 'Auto',
  scaleFactor: 1,
  horizontallyCentered: true,
  verticallyCentered: true,
  collates: true,
  pagesAcross: 1,
  pagesDown: 1,
});

/** Headers and footers that hold nothing. */
export const emptyHeadersAndFooters = (): PageSettings['headersAndFooters'] => ({
  headerFont: helvetica(),
  footerFont: helvetica(),
  firstRegularPage: -1,
  standardHeader: {},
  standardFooter: {},
  firstPagesHeader: {},
  firstPagesFooter: {},
  rectoHeader: {},
  rectoFooter: {},
  newSectionHeader: {},
  newSectionFooter: {},
  backMatterHeader: {},
  backMatterFooter: {},
});

/** The page number, which stands in the middle of a footer. */
const pageNumber = () => ({ center: '<$p>' });

const newPages = (): PageSettings => ({
  useProjectSettings: true,
  useDefaultPaperSize: true,
  printSettings: newPrintSettings(),
  margins: { units: 'Inches', respectPrinterBounds: true, top: 1, bottom: 1, left: 1, right: 1 },
  headersAndFooters: {
    ...emptyHeadersAndFooters(),
    differentFirstPages: true,
    countFirstScriptPage: true,
    standardFooter: pageNumber(),
    rectoFooter: pageNumber(),
    newSectionFooter: pageNumber(),
  },
});

/** Footnotes at the end of the compile, numbered through all of it. */
export const newFootnotes = (): FootnoteSettings => ({
  font: { size: 10, override: false, name: NEW_TEXT.font },
  indentMatchesText: true,
  footnotesUseSingleLineSpacing: true,
  dividerStyle: 'Default',
  footnoteStyle: 'Arabic',
  endnoteStyle: 'Arabic',
  numbering: 'Continuous',
  separator: true,
  endnotesArrangement: { placement: 'End', sectionGrouping: { font: helvetica() } },
  avoidWidowsAndOrphans: true,
  canSplitAcrossPages: true,
  keepAtBottomOfPage: true,
  centerSingleLineFootnotes: false,
  inlinePlainText: { footnotePrefix: '[', footnoteSuffix: ']' },
});

const newEbook = (): EbookSettings => ({
  baseFormat: sampleOf({ ...NEW_TEXT, font: HELVETICA, size: AROUND_SIZE }),
  cssStylesFromDirectFormatting: true,
  endnotesTitle: 'Notes',
  equationsAsMathMl: true,
  tablesAndLists: {
    tableStyle: 'Basic',
    epubListStyle: 'Basic',
    kindleListStyle: 'Basic',
    epubBulletStyle: 'Basic',
    kindleBulletStyle: 'Basic',
  },
  scriptSettings: { hasScriptFormatting: false, css: '' },
  pandocSettings: { version: 2 },
});

/**
 * A new format's model.
 *
 * @param name - The format's name.
 * @param id - The format's ID.
 */
export const newFormatModel = (name: string, id: string) =>
  ({
    name,
    id,
    supportedTypes: [],
    sectionLayouts: STOCK_LAYOUTS.map(stockLayout),
    formattingOptions: { notesBeforeText: true, includeSubtitles: true },
    separatorSettings: {
      folderSeparators: separators(PAGE),
      textSeparators: separators('Double'),
      font: { size: TEXT_SIZE, override: false, name: NEW_TEXT.font },
    },
    titleLinks: {
      updateLinksWithPrefixAndSuffix: { update: true },
      prefixSeparator: { newlinesOnly: true, text: ' - ' },
    },
    pageLayout: {
      blankLineSeparator: { text: '* * *' },
      scriptwriting: {
        pfAsDualDialogue: false,
        moreAndContd: { enabled: false, moreText: '(MORE)', contdText: "(CONT'D)" },
        elements: {
          character: 'Character',
          dialogue: 'Dialogue',
          parenthetical: 'Parenthetical',
        },
      },
    },
    transformations: {
      plainTextConversion: { state: 'Off', conversion: 'Spacing+Indents' },
      underlineHyperlinks: true,
      outlineIndent: { state: 'Off', indent: '18.0' },
    },
    replacements: [],
    statistics: {
      excludeFrontMatter: true,
      excludeBackMatter: true,
      countAllText: true,
      countMainText: true,
      includeFootnotes: true,
    },
    tables: { convertToImages: { maxWidth: 600, convert: false } },
    footnotesAndComments: {
      footnotes: newFootnotes(),
      comments: {
        annotationsRtfType: 'Comments',
        annotationPrefix: '[',
        annotationSuffix: ']',
        commentFormat: { use: false, template: COMMENT_FORMAT },
      },
    },
    pageSettings: newPages(),
    printPdf: {
      colorHyperlinks: true,
      generatePdfOutline: true,
      internalLinkColor: [LINK_RED, LINK_GREEN, LINK_BLUE],
    },
    rtf: {
      includeStyles: true,
      columns: { location: 'FirstPage', number: 2, twipsBetween: 360 },
      formatHyperlinks: true,
    },
    scriptFormats: {
      breakDialogueAndActionAtSentences: true,
      includeRevisionColors: true,
      summaryFont: { size: AROUND_SIZE, name: '.AppleSystemUIFont' },
      scriptNoteFont: { size: AROUND_SIZE, name: 'Courier' },
    },
    html: { useCenteredBodyTable: { width: 600, use: true }, fullPageImageWidth: 600 },
    plainText: { extension: '' },
    mmd: {
      metadata: [{ isProjectMetadataPlaceholder: true, value: '' }],
      addClosingHashesToTitles: true,
      latexDocumentClass: 'Memoir',
    },
    ebook: newEbook(),
    postProcessing: { enabled: false, type: 'Script' },
  }) satisfies Scrformat;
