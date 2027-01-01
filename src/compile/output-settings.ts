/**
 * The shapes of a compile format's settings for outputs other than MultiMarkdown: page layout,
 * PDF, RTF, scripts, ebooks, statistics and footnote placement. `scrformat-output.ts` reads and
 * writes them.
 */
import type { DocumentText } from '../document/document.ts';
import type { PrintSettings } from '../project/print-settings.ts';
import type { FontChoice } from './scrformat-layouts.ts';
import type { Keeps } from '../xml/xml-kept.ts';

/** The page layout format's own settings: text that follows the compile, and widow control. */
export interface PageLayout extends Keeps {
  /** Whether the compile keeps a paragraph's first or last line off a page by itself. */
  widowAndOrphanControl?: boolean;
  /** Text added at the start of a plain-text compile. */
  documentPrefix?: string;
  /** Text added at the end of the compiled document. */
  documentSuffix?: string;
  /** What stands for an empty line between paragraphs, and whether it is on. */
  blankLineSeparator?: Keeps & {
    /** Whether the replacement is on, as Scrivener writes it. */
    state?: string;
    /** The text that stands for the empty line. */
    text: string;
  };
  /** How a script is laid out on the page. */
  scriptwriting?: Keeps & {
    /** Whether the compile sets the paragraphs marked for it as dual dialogue. */
    pfAsDualDialogue?: boolean;
    /** The marks set where a speech breaks across a page. */
    moreAndContd?: Keeps & {
      /** Whether the compile adds the marks. */
      enabled: boolean;
      /** The mark at the foot of the page, such as `(MORE)`. */
      moreText: string;
      /** The mark after the name on the next page, such as `(CONT'D)`. */
      contdText: string;
    };
    /** The script elements that make up a broken speech, by name. */
    elements?: Keeps & {
      /** The element that names who speaks. */
      character?: string;
      /** The element that holds the speech. */
      dialogue?: string;
      /** The element for a direction inside a speech. */
      parenthetical?: string;
    };
    /** Whether a page break waits for a sentence to end. */
    avoidSplitSentences?: boolean;
  };
}

/** What the compile's word and character counts take in. */
export interface Statistics extends Keeps {
  /** Whether the counts leave out front matter. */
  excludeFrontMatter: boolean;
  /** Whether the counts leave out back matter. */
  excludeBackMatter: boolean;
  /** Whether every compiled word counts, titles and all. */
  countAllText?: boolean;
  /** Whether only the items' main text counts. */
  countMainText: boolean;
  /** Whether the notes that a layout writes count. */
  countNotes?: boolean;
  /** Whether the synopses that a layout writes count. */
  countSynopses?: boolean;
  /** Whether the character counts leave out the spaces. */
  spacesExcludeWhitespace?: boolean;
  /** Whether footnotes count. */
  includeFootnotes?: boolean;
  /** Whether the comments and annotations that the compile keeps count. */
  includeAnnotations?: boolean;
}

/** A header or footer: its text on the left, centre and right. */
export interface HeaderOrFooter extends Keeps {
  /** The text in the middle. */
  center?: string;
  /** The text on the left. */
  left?: string;
  /** The text on the right. */
  right?: string;
}

/** The headers and footers of a printed compile, and which pages take which. */
export interface HeadersAndFooters extends Keeps {
  /** Whether the compile draws a line above the footer. */
  footerDivider?: boolean;
  /** The headers' font. */
  headerFont: FontChoice;
  /** The footers' font. */
  footerFont: FontChoice;
  /** Whether a section's first page takes its own header and footer. */
  differentFirstPages?: boolean;
  /** Whether a script's first page has a number. */
  countFirstScriptPage?: boolean;
  /** Whether right-hand pages take their own header and footer. */
  differentAlternatingPages?: boolean;
  /** Whether a page that starts a new section takes its own header and footer. */
  differentNewPages?: boolean;
  /** The page the regular header and footer start on. */
  firstRegularPage: number;
  /** Whether a section of one page shows no header or footer. */
  omitFromSinglePages?: boolean;
  /** Whether a blank page shows no header or footer. */
  omitFromBlankPages?: boolean;
  /** The header on most pages. */
  standardHeader: HeaderOrFooter;
  /** The footer on most pages. */
  standardFooter: HeaderOrFooter;
  /** The header on a section's first page. */
  firstPagesHeader: HeaderOrFooter;
  /** The footer on a section's first page. */
  firstPagesFooter: HeaderOrFooter;
  /** The header on right-hand pages. */
  rectoHeader: HeaderOrFooter;
  /** The footer on right-hand pages. */
  rectoFooter: HeaderOrFooter;
  /** The header on a page that starts a new section. */
  newSectionHeader: HeaderOrFooter;
  /** The footer on a page that starts a new section. */
  newSectionFooter: HeaderOrFooter;
  /** The header on back matter pages. */
  backMatterHeader: HeaderOrFooter;
  /** The footer on back matter pages. */
  backMatterFooter: HeaderOrFooter;
}

/** A printed compile's paper, margins, headers and footers. */
export interface PageSettings extends Keeps {
  /** Whether the compile uses the project's own page setup instead of the format's. */
  useProjectSettings?: boolean;
  /** Whether the compile uses the printer's default paper size. */
  useDefaultPaperSize?: boolean;
  /** The paper and printer settings the format keeps. */
  printSettings?: PrintSettings;
  /** The page's margins. */
  margins: Keeps & {
    /** The unit of the margins. */
    units: string;
    /** Whether the margins keep inside what the printer can print. */
    respectPrinterBounds?: boolean;
    /** The top margin. */
    top: number;
    /** The bottom margin. */
    bottom: number;
    /** The left margin. */
    left: number;
    /** The right margin. */
    right: number;
    /** The space between the page's top edge and the header. */
    headerMargin?: number;
    /** The space between the page's bottom edge and the footer. */
    footerMargin?: number;
  };
  /** The headers and footers. */
  headersAndFooters: HeadersAndFooters;
}

/** The settings of a PDF or printed compile. */
export interface PrintPdf extends Keeps {
  /** Whether the compile colours links. */
  colorHyperlinks?: boolean;
  /** Whether the compile makes the PDF for print-on-demand services. */
  optimizeForPrintOnDemand?: boolean;
  /** Whether the PDF gets an outline of its sections. */
  generatePdfOutline?: boolean;
  /** The colour of links inside the document: red, green and blue, each from 0 to 1. */
  internalLinkColor: number[];
  /** Whether the compile converts the PDF to PDF/X-3. */
  convertPdfToPdfX3?: boolean;
}

/** The settings of an RTF compile. */
export interface RtfSettings extends Keeps {
  /** Whether the RTF carries the styles as named styles. */
  includeStyles: boolean;
  /** The text's columns. */
  columns: Keeps & {
    /** Which pages the columns apply to. */
    location?: string;
    /** How many columns. */
    number?: number;
    /** The space between columns, in twips. */
    twipsBetween?: number;
  };
  /** Whether the compile formats links as links. */
  formatHyperlinks?: boolean;
  /** Whether each script element gets its own style. */
  addScriptElementStyles?: boolean;
}

/** The settings of a script compile. */
export interface ScriptFormats extends Keeps {
  /** Whether a dialogue or action block that crosses a page breaks only at a sentence's end. */
  breakDialogueAndActionAtSentences: boolean;
  /** Whether the compile keeps revision colours. */
  includeRevisionColors: boolean;
  /** The font of summaries. */
  summaryFont: FontChoice;
  /** The font of script notes. */
  scriptNoteFont: FontChoice;
}

/** The settings of an ebook compile. */
export interface EbookSettings extends Keeps {
  /** The formatting the ebook's text starts from, as RTF. */
  baseFormat: DocumentText;
  /** The format's own CSS, and where it comes from. */
  css?: Keeps & {
    /** Where the CSS comes from. */
    source: string;
    /** The CSS itself. */
    text: string;
  };
  /** Whether the compile makes CSS styles from the text's direct formatting. */
  cssStylesFromDirectFormatting?: boolean;
  /** The title of the endnotes' page. */
  endnotesTitle: string;
  /** Whether the compile writes equations as MathML. */
  equationsAsMathMl: boolean;
  /** Where the compile removes a paragraph's first-line indent. */
  headIndents?: Keeps & {
    /** In a new section's first paragraph. */
    flattenNew?: boolean;
    /** In the first paragraph after a heading. */
    flattenAfterHeadings?: boolean;
    /** In the first paragraph after a separator. */
    flattenAfterSeparators?: boolean;
    /** In the first paragraph after an empty line. */
    flattenAfterBlankLines?: boolean;
  };
  /** The styles of tables and lists. */
  tablesAndLists: Keeps & {
    /** The tables' style. */
    tableStyle: string;
    /** The style of numbered lists in an ePub. */
    epubListStyle: string;
    /** The style of numbered lists in a Kindle book. */
    kindleListStyle: string;
    /** The style of bulleted lists in an ePub. */
    epubBulletStyle: string;
    /** The style of bulleted lists in a Kindle book. */
    kindleBulletStyle: string;
  };
  /** How the compile carries script formatting into the ebook. */
  scriptSettings: Keeps & {
    /** Whether the text has script formatting. */
    hasScriptFormatting: boolean;
    /** The CSS for the script elements. */
    css: string;
  };
  /** The settings for Pandoc, which some ebook compiles run. */
  pandocSettings: Keeps & {
    /** The settings' version. */
    version: number;
  };
}

/** How the compile places and numbers footnotes and endnotes on the page. */
export interface FootnoteSettings extends Keeps {
  /** The notes' font. */
  font: FontChoice;
  /** Whether a note's indents match the text's. */
  indentMatchesText?: boolean;
  /** Whether footnotes are single-spaced. */
  footnotesUseSingleLineSpacing?: boolean;
  /** Whether endnotes are single-spaced. */
  endnotesUseSingleLineSpacing?: boolean;
  /**
   * How the compile sets footnotes apart from the text: none, a full-width line, a centred one or
   * the default.
   */
  dividerStyle: string;
  /** The numbers, letters or symbols that mark footnotes. */
  footnoteStyle: string;
  /** The numbers, letters or symbols that mark endnotes. */
  endnoteStyle: string;
  /** Whether a note shows its number full size, followed by a full stop and a space. */
  usePeriodSpaceStyle?: boolean;
  /** Whether the compile sets the note's marker in the text smaller than the text. */
  reduceMarkerSize?: boolean;
  /** Whether footnote numbers run on, or start again on each page or section. */
  numbering?: string;
  /** Whether a separator goes before the list of endnotes. */
  separator: boolean;
  /** Where endnotes go. */
  endnotesArrangement: Keeps & {
    /** Where endnotes gather: at the document's end, or before page breaks. */
    placement: string;
    /** Whether the compile groups endnotes by section, and the group headings' font. */
    sectionGrouping: Keeps & {
      /** Whether the compile groups endnotes by section. */
      group?: boolean;
      /** The group headings' font. */
      font: FontChoice;
    };
  };
  /** The ID of the paragraph style an ebook's endnotes take. */
  footnotesStyleId?: string;
  /** Whether the compile keeps a note's first or last line off a page by itself. */
  avoidWidowsAndOrphans?: boolean;
  /** Whether a footnote may continue on the next page. */
  canSplitAcrossPages?: boolean;
  /** Whether footnotes sit at the page's foot even when the text ends higher. */
  keepAtBottomOfPage?: boolean;
  /** Whether a page's footnote is centred when it is the only one and one line long. */
  centerSingleLineFootnotes?: boolean;
  /** The markers around a footnote embedded inline in plain text. */
  inlinePlainText: Keeps & {
    /** The text before the footnote. */
    footnotePrefix: string;
    /** The text after the footnote. */
    footnoteSuffix: string;
  };
}
