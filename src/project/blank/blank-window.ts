/** The window state of a new project, as Scrivener keeps it: its first document in one editor. */
import type { PlistScalar, PlistValue } from '../../xml/plist.ts';

const NO_PAGES = { facing: false, on: false };
const NO_LINE_NUMBERS = { interval: 1, on: false };

/** An editor's text, with nothing shown beside it. */
const editorText = () => ({
  showRuler: false,
  pageLayout: NO_PAGES,
  typewriterScrolling: false,
  lineNumbers: NO_LINE_NUMBERS,
});

/** What both editors show of a group, a text and the copyholder. */
const editorPanes = () => ({
  text: { ...editorText(), selection: '0,0' },
  outliner: {
    columns: ['title', 'label', 'status', 'sectionType'],
    titlesOnly: false,
    hideIcons: false,
    showNumbers: false,
    keywordsAsChips: true,
    fixedRowHeights: false,
  },
  corkboard: {
    cardsAcross: -1,
    keywordChips: 5,
    sizeCardsToFit: true,
    cardHeightRatio: '0.6666',
    sectionsArrangement: 'Wrap',
    labelThreadsUseColumns: false,
  },
  copyholder: {
    preferredOrientation: 'Vertical',
    verticalPos: 'Right',
    horizontalPos: 'Bottom',
    text: editorText(),
  },
});

const VIEW = {
  showHeader: true,
  showFooter: true,
  groupsViewMode: 'Corkboard',
  selectionAffects: 'None',
};

/**
 * The window state in `Settings/ui-common.xml`.
 *
 * @param draft - The Draft folder's ID, which the binder shows open.
 * @param first - The first document's ID, which the first editor shows.
 */
export const blankWindow = (draft: string, first: string) => ({
  binder: {
    show: true,
    showCollections: false,
    selectedCollection: 0,
    subdocumentCounts: false,
    expandedItems: [draft],
    selection: [first],
    searchResultsSort: { titles: 'Ascending', dates: 'Ascending', sort: 'None' },
  },
  inspector: {
    show: false,
    view: 'Notes',
    showProjectBookmarks: false,
    showSimilarTexts: false,
    collapse: ['CustomMetaData'],
    footnoteNumbers: { prompt: false, on: false },
  },
  split: 'None',
  binderAffects: 'Current',
  labels: {
    binder: { fullWidth: false, on: false },
    icons: false,
    indexCards: false,
    outlinerRows: false,
    scriveningsTitles: false,
  },
  corkboards: {
    labelIndicators: true,
    stamps: false,
    keywords: false,
    numbers: { restart: false, on: false },
    snapToGrid: false,
    blankCardsAsGhosts: false,
  },
  text: {
    showFormatBar: true,
    useVerticalLayout: false,
    showScriveningsTitles: false,
    showInvisibles: false,
    revisionMode: 0,
    textChecking: { spelling: true, grammar: false, smartQuotes: true, smartDashes: true },
  },
  fullScreen: { showRuler: false, pageLayout: NO_PAGES, typewriterScrolling: true },
  editors: {
    primary: 'Editor1',
    editor1: {
      view: {
        ...VIEW,
        currentViewMode: 'Single',
        content: [first],
        navigationHistory: {
          currentIndex: 0,
          items: [{ type: 'BinderItems', viewMode: 'Single', items: [first] }],
        },
      },
      ...editorPanes(),
    },
    editor2: { view: VIEW, ...editorPanes() },
  },
});

const real = (value: string): PlistScalar => ({ kind: 'real', value });
const words = (value: string): PlistScalar => ({ kind: 'string', value });
const scaled = (value = '1'): PlistValue => new Map([['textScaleFactor', real(value)]]);

/**
 * The window state in `Settings/ui.plist`: how far each text is zoomed, and the sizes of the panes.
 * It names no place on a screen, so Scrivener puts the window where it puts a new one.
 */
export const blankPanes = (): PlistValue =>
  new Map<string, PlistValue>([
    ['NotesScaleFactor', real('1')],
    ['binderSplitFrames', [words('{{0, 0}, {265, 650}}'), words('{{266, 0}, {734, 650}}')]],
    ['bookmarksSelectionInfo', new Map()],
    [
      'collectionsRepresentedBinderDocumentsInfo',
      new Map([
        ['MainID', words('')],
        ['SupportingID', words('')],
      ]),
    ],
    ['fullScreenTextEditorSettings', scaled('1.25')],
    ['inspectorSplitFrames', [words('{{0, 0}, {512, 640}}')]],
    ['inspectorWidth', real('248')],
    ['mainDocumentEditor.dockedQRTextSettings', scaled()],
    ['mainDocumentEditor.scrollRect', words('{{-50, 0}, {719, 560}}')],
    ['mainDocumentEditor.textEditorState', scaled()],
    ['supportingDocumentEditor.dockedQRTextSettings', scaled()],
    ['supportingDocumentEditor.scrollRect', words('{{0, 0}, {606, 290}}')],
    ['supportingDocumentEditor.textEditorState', scaled()],
    ['supportingDocumentViewIsCurrent', false],
  ]);
