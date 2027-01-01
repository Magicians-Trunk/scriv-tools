/**
 * The two Markdown formats of a new project, GitHub and MultiMarkdown, each made from its layouts
 * and what its styles write.
 */
import { sampleOf, tabStops } from '../../document/sample-look.ts';
import type { SampleLook } from '../../document/sample-look.ts';
import { plainDocument } from '../../document/document.ts';
import {
  emptyHeadersAndFooters,
  layoutFormatting,
  NEW_TEXT,
  NEW_TEXT_TABS,
  newFootnotes,
  newFormatModel,
  newPrintSettings,
  separators,
} from '../../compile/new-format-model.ts';
import type { LayoutLooks } from '../../compile/new-format-model.ts';
import type { Scrformat } from '../../compile/scrformat.ts';
import type { FormatStyleModel, SectionLayoutModel } from '../../compile/scrformat-layouts.ts';
import type { StyleType } from '../project-styles.ts';
import type { IdSource } from '../project-ids.ts';
import { BLANK_STYLES, TEXT_FONT } from './blank-styles.ts';

const LOOKS = new Map(BLANK_STYLES.map(({ name, look }) => [name, look]));
const TYPES = new Map(BLANK_STYLES.map(({ name, type }) => [name, type]));

/** The size of small text in a format, such as footnotes, in points. */
const SMALL = { size: 12, name: TEXT_FONT.font };

/** What a format's style writes, and its look where that is not the project's. */
interface FormatStyleValues extends Pick<
  FormatStyleModel,
  'fontChange' | 'prefix' | 'suffix' | 'paraPrefix' | 'rawMarkup'
> {
  name: string;
  /** Its type, for a style that the project does not have. */
  type?: StyleType;
  /** Its look, or `null` for a style that sets none. The project's style's by default. */
  look?: SampleLook | null;
}

/** A style that writes these marks on both sides of its text. */
const marks = (name: string, mark: string, close = mark): FormatStyleValues => ({
  name,
  prefix: mark,
  suffix: close,
});

/** The hashes of a heading. */
const heading = (level: number): FormatStyleValues => ({
  name: `Heading ${level}`,
  prefix: `${'#'.repeat(level)} `,
});

/** An alert of GitHub's: a quote that starts with its kind. */
const alert = (name: string): FormatStyleValues => ({
  name,
  prefix: `> [!${name.toUpperCase()}]\n`,
  suffix: '\n',
  paraPrefix: '> ',
});

const HEADING_LEVELS = [1, 2, 3, 4, 5, 6];
const CODE_FENCE = '```';

const GITHUB_STYLES: readonly FormatStyleValues[] = [
  ...HEADING_LEVELS.map(heading),
  { name: 'Centered Text' },
  { name: 'Block Quote' },
  { name: 'Attribution' },
  { ...marks('Code Block', `${CODE_FENCE}\n`, `\n${CODE_FENCE}\n`), rawMarkup: true },
  { name: 'Code Span' },
  { name: 'Bullet List' },
  { name: 'Numbered List' },
  { name: 'Caption' },
  marks('Strong', '**'),
  marks('Emphasis', '*'),
  marks('Strong Emphasis', '***'),
  { ...alert('Note'), look: { ...TEXT_FONT, paragraph: { leftIndent: 720 } } },
  marks('Keyboard', '<kbd>', '</kbd>'),
  ...['Tip', 'Important', 'Warning', 'Caution'].map((name) => ({ ...alert(name), look: null })),
];

/** The font of code in the MultiMarkdown format. */
const MARKUP: SampleLook = {
  font: 'Menlo-Regular',
  size: 12,
  paragraph: { tabs: NEW_TEXT_TABS },
};

/** A list in the text of a new format: a hanging indent, with a stop for its marker. */
const LISTED: SampleLook = {
  ...NEW_TEXT,
  paragraph: {
    tabs: tabStops(220, 500, 2),
    defaultTab: 720,
    leftIndent: 720,
    firstIndent: -720,
  },
};

const MULTIMARKDOWN_STYLES: readonly FormatStyleValues[] = [
  { ...marks('Addition', '{++', '++}'), type: 'Char', look: MARKUP },
  { ...marks('Deletion', '{--', '--}'), type: 'Char', look: MARKUP },
  { ...marks('Highlight', '{==', '==}'), type: 'Char', look: MARKUP },
  {
    name: 'Block Quote',
    look: {
      ...MARKUP,
      paragraph: { tabs: tabStops(1120, 560, 11), leftIndent: 720, spaceAfter: 280 },
    },
  },
  {
    ...marks('Code Block', `${CODE_FENCE}\n`, `\n${CODE_FENCE}`),
    rawMarkup: true,
    look: { ...MARKUP, paragraph: { defaultTab: 580 } },
  },
  {
    name: 'Caption',
    look: { ...MARKUP, paragraph: { tabs: NEW_TEXT_TABS, alignment: 'center' } },
  },
  { name: 'Code Span', look: MARKUP },
  {
    name: 'Attribution',
    fontChange: 'Size',
    look: {
      ...NEW_TEXT,
      size: 12.7,
      paragraph: {
        tabs: tabStops(720, 360, 3),
        leftIndent: 720,
        spaceAfter: 240,
        alignment: 'right',
      },
    },
  },
  { name: 'Bullet List', type: 'Para+Char', fontChange: 'Size', look: LISTED },
  { name: 'Numbered List', fontChange: 'Face+Size', look: LISTED },
  { name: 'Emphasis', look: { ...NEW_TEXT, font: 'Arial-ItalicMT', italic: true } },
  { ...heading(3), look: null },
  { name: 'Note', prefix: '> **Note:** ' },
  heading(4),
  { ...heading(1), look: null },
  { ...heading(2), look: null },
];

/** A format's style, from what it writes. */
const formatStyle =
  (ids: IdSource) =>
  ({ name, type, look, ...written }: FormatStyleValues): FormatStyleModel => {
    const shown = look === undefined ? LOOKS.get(name) : look;
    return {
      name,
      id: ids(`style ${name}`),
      type: type ?? TYPES.get(name)!,
      ...(shown ? { format: sampleOf(shown) } : {}),
      ...written,
    };
  };

/** What sets one layout apart, and the text it writes before a section. */
type LayoutValues = Pick<SectionLayoutModel, 'name' | 'include' | 'titles'> & {
  before?: string;
  /** The looks of its parts. One plain look by default. */
  looks?: LayoutLooks;
};

/** One look for each part of a layout. */
const PLAIN = { title: TEXT_FONT, text: TEXT_FONT, subtitles: TEXT_FONT };

const formatLayout =
  (ids: IdSource) =>
  ({ before, looks = PLAIN, ...layout }: LayoutValues): SectionLayoutModel => ({
    ...layout,
    id: ids(`layout ${layout.name}`),
    blankLineSeparator: { skipStyles: true, text: '' },
    ...(before === undefined
      ? {}
      : { prefix: { afterTitle: false, document: plainDocument(before) } }),
    formatting: layoutFormatting(looks),
    separators: { useDefault: true, ...separators('Single') },
  });

/** The names of the layouts that a new project gives its section types. */
export const FOLDER_TITLE = 'Folder Title';
export const TITLE_AND_TEXT = 'Title and Text';
export const TEXT_ONLY = 'Text Only';

const GITHUB_LAYOUTS: readonly LayoutValues[] = [
  { name: FOLDER_TITLE, include: { titles: true } },
  {
    name: TITLE_AND_TEXT,
    include: { titles: true, text: true },
    titles: {
      runInHead: false,
      mmdHashCount: 1,
      prefix: { text: '' },
      suffix: { text: '' },
    },
  },
  { name: TEXT_ONLY, include: { text: true } },
];

/** The YAML block before a page for an agent, from the item's custom metadata. */
const frontmatter = (...keys: string[]) =>
  [
    '---',
    ...keys.map((key) => `${key.toLowerCase()}: <$custom:Frontmatter${key}>`),
    '---',
    '',
    '',
  ].join('\n');

/** The looks of a layout for text that holds its own Markdown. */
const MARKUP_LOOKS: LayoutLooks = {
  title: MARKUP,
  aroundTitle: { ...MARKUP, font: TEXT_FONT.font },
  text: MARKUP,
  body: { ...MARKUP, paragraph: { tabs: NEW_TEXT_TABS, spaceAfter: 240 } },
  subtitles: MARKUP,
};

/** A layout of the text alone, which holds its own Markdown. */
const markupLayout = (name: string, before?: string): LayoutValues => ({
  name,
  include: { text: true },
  looks: MARKUP_LOOKS,
  ...(before === undefined ? {} : { before }),
});

const MULTIMARKDOWN_LAYOUTS: readonly LayoutValues[] = [
  markupLayout('Heading'),
  markupLayout('Text Section with Heading'),
  markupLayout('Text Section'),
  markupLayout('Skill', frontmatter('Name', 'Description')),
  markupLayout('Agent', frontmatter('Name', 'Description', 'Model')),
  markupLayout('Agent with Tools', frontmatter('Name', 'Description', 'Model', 'Tools')),
  { name: TITLE_AND_TEXT, include: { titles: true, text: true }, titles: { mmdHashCount: 1 } },
  { name: TEXT_ONLY, include: { text: true } },
];

/** The settings by which both formats write Markdown: an empty line between paragraphs. */
const markdownSettings = (ids: IdSource) => ({
  separatorSettings: {
    folderSeparators: separators('Double'),
    textSeparators: separators('Double'),
    font: { size: TEXT_FONT.size, override: false, name: TEXT_FONT.font },
  },
  pageLayout: {
    scriptwriting: {
      pfAsDualDialogue: false,
      moreAndContd: { enabled: false, moreText: '', contdText: '' },
      elements: {},
    },
  },
  mmd: {
    metadata: [{ isProjectMetadataPlaceholder: true, value: '' }],
    blockQuoteStyleId: ids('style Block Quote'),
    codeSpanId: ids('style Code Span'),
    captionStyleId: ids('style Caption'),
    latexDocumentClass: 'Memoir',
    usePandocSyntax: true,
  },
  postProcessing: { enabled: false, type: 'Path' },
});

/** A new format's footnotes, with none of the settings for how they print turned on. */
function plainFootnotes() {
  const footnotes = newFootnotes();
  delete footnotes.indentMatchesText;
  delete footnotes.footnotesUseSingleLineSpacing;
  return footnotes;
}

const PLAIN_TEXT = { state: 'On', conversion: 'Para' };

/** The GitHub format, which writes Markdown for a repository. */
export function githubFormat(name: string, ids: IdSource): Scrformat {
  const base = newFormatModel(name, ids('format'));
  return {
    name,
    id: base.id,
    replacements: [],
    tables: base.tables,
    plainText: base.plainText,
    ...markdownSettings(ids),
    supportedTypes: ['mmd'],
    sectionLayouts: GITHUB_LAYOUTS.map(formatLayout(ids)),
    styles: GITHUB_STYLES.map(formatStyle(ids)),
    transformations: {
      removeSmartPunctuation: true,
      plainTextConversion: PLAIN_TEXT,
      outlineIndent: base.transformations.outlineIndent,
    },
    footnotesAndComments: {
      footnotes: {
        ...plainFootnotes(),
        font: { ...SMALL, override: false },
        separator: false,
        inlinePlainText: { footnotePrefix: '', footnoteSuffix: '' },
      },
      comments: { annotationsRtfType: 'Comments', annotationPrefix: '', annotationSuffix: '' },
    },
    pageSettings: {
      printSettings: newPrintSettings(),
      margins: { units: 'CM', respectPrinterBounds: true, top: 0, bottom: 0, left: 0, right: 0 },
      headersAndFooters: emptyHeadersAndFooters(),
    },
    printPdf: { internalLinkColor: [0, 0, 1] },
    rtf: { includeStyles: false, columns: base.rtf.columns },
    scriptFormats: {
      breakDialogueAndActionAtSentences: false,
      includeRevisionColors: false,
      summaryFont: SMALL,
      scriptNoteFont: SMALL,
    },
    html: { useCenteredBodyTable: { width: 600, use: false }, fullPageImageWidth: 0 },
    ebook: {
      ...base.ebook,
      baseFormat: sampleOf({ ...TEXT_FONT, paragraph: { spaceAfter: 280 } }),
      endnotesTitle: '',
      equationsAsMathMl: false,
    },
  };
}

/** The MultiMarkdown format, which marks changes and comments as CriticMarkup. */
export function multiMarkdownFormat(name: string, ids: IdSource): Scrformat {
  const base = newFormatModel(name, ids('format'));
  const settings = markdownSettings(ids);
  return {
    ...base,
    ...settings,
    separatorSettings: { ...settings.separatorSettings, font: base.separatorSettings.font },
    pageLayout: { ...settings.pageLayout, blankLineSeparator: base.pageLayout.blankLineSeparator },
    supportedTypes: ['mmd', 'pandoc-docx', 'pandoc-docbook', 'pandoc-epub'],
    sectionLayouts: MULTIMARKDOWN_LAYOUTS.map(formatLayout(ids)),
    styles: MULTIMARKDOWN_STYLES.map(formatStyle(ids)),
    transformations: {
      removeSmartPunctuation: true,
      ...base.transformations,
      plainTextConversion: PLAIN_TEXT,
    },
    footnotesAndComments: {
      footnotes: { ...newFootnotes(), font: { ...SMALL, override: false } },
      comments: {
        annotationsRtfType: 'Comments',
        annotationPrefix: '{>>',
        annotationSuffix: '<<}',
        commentFormat: { use: true, template: '{==<$lnk>==}{>><$cmt><<}' },
      },
    },
    rtf: { includeStyles: base.rtf.includeStyles, columns: base.rtf.columns },
    plainText: { extension: 'txt' },
    ebook: { ...base.ebook, pandocSettings: { version: 3 } },
  };
}
