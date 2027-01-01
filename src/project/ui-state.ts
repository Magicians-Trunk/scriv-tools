/**
 * `Settings/ui-common.xml`: how Scrivener last showed the project's window, on every platform. A
 * save writes back, where they were, the elements and attributes that the model does not read. So
 * the library can change and save a project made from one of Scrivener's own templates.
 */
import {
  attribute,
  element,
  integer,
  list,
  optionalChild,
  optionalList,
  optionalTextChild,
  repeated,
  string,
  text,
  textChild,
  textElement,
  yesNo,
} from '../xml/xml-codec.ts';
import { keptField } from '../xml/xml-kept.ts';
import { ids } from '../binder/binder-item.ts';

const itemId = textElement('ItemID', string);
const yes = (name: string) => textChild(name, yesNo);
const word = (name: string) => textChild(name, string);
const on = text(yesNo);
/** What an element holds that its model does not read, kept as it was. */
const kept = keptField();
/** What an element whose model reads its text holds beside it: its attributes, kept as they were. */
const keptBesideText = keptField({ text: true });

/** Text settings an editor, its copyholder and full screen share. */
const pageLayout = element('PageLayout', {
  /** Whether pages show as facing pairs. */
  facing: attribute('Facing', yesNo),
  /** Whether the text shows in page view. */
  on,
  /** The attributes the model does not read, kept as they were. */
  kept: keptBesideText,
});
const lineNumbers = element('LineNumbers', {
  /** Every how many lines a number shows. */
  interval: attribute('Interval', integer),
  /** Whether line numbers show. */
  on,
  /** The attributes the model does not read, kept as they were. */
  kept: keptBesideText,
});

function child<T>(codec: Parameters<typeof optionalChild<T>>[0]) {
  return optionalChild(codec);
}

const copyholderText = element('Text', {
  /** Whether the ruler shows. */
  showRuler: yes('ShowRuler'),
  /** Page view, and whether its pages face. */
  pageLayout: child(pageLayout),
  /** Whether the line that the person types stays at one height in the window. */
  typewriterScrolling: yes('TypewriterScrolling'),
  /** Line numbers, and how often they show. */
  lineNumbers: child(lineNumbers),
  kept,
});

const editorText = element('Text', {
  /** Whether the ruler shows. */
  showRuler: yes('ShowRuler'),
  /** Page view, and whether its pages face. */
  pageLayout: child(pageLayout),
  /** Whether the line that the person types stays at one height in the window. */
  typewriterScrolling: yes('TypewriterScrolling'),
  /** Line numbers, and how often they show. */
  lineNumbers: child(lineNumbers),
  /** Where the selection in the text was, as start and length: `0,0`. */
  selection: word('Selection'),
  kept,
});

const historyItem = element('HistoryItem', {
  /** What the entry shows, such as `BinderItems`. */
  type: attribute('Type', string),
  /** How Scrivener showed it: `Single`, `Corkboard` and so on. */
  viewMode: attribute('ViewMode', string),
  /** The IDs of the items it shows: more than one for items shown together in Scrivenings. */
  items: text(ids),
  /** The attributes the model does not read, kept as they were. */
  kept: keptBesideText,
});

const view = element('View', {
  /** Whether the editor's header bar shows. */
  showHeader: yes('ShowHeader'),
  /** Whether the editor's footer bar shows. */
  showFooter: yes('ShowFooter'),
  /** How a group of items shows by default: `Corkboard`, `Outline` and so on. */
  groupsViewMode: word('GroupsViewMode'),
  /** How the items in the editor show now. */
  currentViewMode: optionalTextChild('CurrentViewMode', string),
  /** What a selection in this editor changes in the other, or `None`. */
  selectionAffects: word('SelectionAffects'),
  /** The IDs of the items the editor shows. */
  content: optionalList('Content', itemId),
  /** The editor's back and forward history. */
  navigationHistory: child(
    element('NavigationHistory', {
      /** Which entry is the one shown, from 0. */
      currentIndex: attribute('CurrentIndex', integer),
      /** Each entry, oldest first. */
      items: repeated(historyItem),
      kept,
    }),
  ),
  kept,
});

const outliner = element('Outliner', {
  /** The IDs of the columns shown, in order: `title`, `label` and so on. */
  columns: list('Columns', textElement('ColID', string)),
  /** The IDs of the items whose rows are expanded, when any are. */
  expandedItems: optionalList('ExpandedItems', itemId),
  /** Whether rows show titles without synopses. */
  titlesOnly: yes('TitlesOnly'),
  /** Whether the item icons are hidden. */
  hideIcons: yes('HideIcons'),
  /** Whether rows show numbers. */
  showNumbers: yes('ShowNumbers'),
  /** Whether keywords show as coloured chips. */
  keywordsAsChips: yes('KeywordsAsChips'),
  /** Whether every row keeps one height. */
  fixedRowHeights: yes('FixedRowHeights'),
  kept,
});

const corkboard = element('Corkboard', {
  /** How many cards fit across, or `-1` to fit as many as the width takes. */
  cardsAcross: textChild('CardsAcross', integer),
  /** How many keyword chips a card shows. */
  keywordChips: textChild('KeywordChips', integer),
  /** Whether cards grow and shrink to fill the width. */
  sizeCardsToFit: yes('SizeCardsToFit'),
  /** A card's height over its width, such as `0.6666`. */
  cardHeightRatio: word('CardHeightRatio'),
  /** How Scrivener lays out the cards of several items, such as `Wrap`. */
  sectionsArrangement: word('SectionsArrangement'),
  /** Whether label threads run down columns rather than across rows. */
  labelThreadsUseColumns: yes('LabelThreadsUseColumns'),
  kept,
});

/** A copyholder's items: Scrivener writes this list's element open when it has none. */
const copyholderContent = element('Content', {
  /** The IDs of the items the copyholder shows. */
  items: repeated(itemId),
  kept,
});
const openWhenEmpty = {
  ...copyholderContent,
  write: (value: Parameters<typeof copyholderContent.write>[0]) => ({
    content: [],
    ...copyholderContent.write(value),
  }),
};

const copyholder = element('Copyholder', {
  /** Whether it splits the editor `Vertical` or `Horizontal`. */
  preferredOrientation: attribute('PreferredOrientation', string),
  /** Which side it takes in a vertical split: `Left` or `Right`. */
  verticalPos: attribute('VerticalPos', string),
  /** Which side it takes in a horizontal split: `Top` or `Bottom`. */
  horizontalPos: attribute('HorizontalPos', string),
  /** The items it shows. */
  content: child(openWhenEmpty),
  /** How its text shows. */
  text: child(copyholderText),
  kept,
});

const editor = (name: string) =>
  element(name, {
    /** What the editor shows, and how. */
    view: child(view),
    /** How its text shows. */
    text: child(editorText),
    /** How its outliner shows. */
    outliner: child(outliner),
    /** How its corkboard shows. */
    corkboard: child(corkboard),
    /** Its copyholder, when one is open. */
    copyholder: child(copyholder),
    kept,
  });

const binder = element('Binder', {
  /** Whether the binder shows. */
  show: attribute('Show', yesNo),
  /** Whether the collections show above it. */
  showCollections: yes('ShowCollections'),
  /** Which collection is chosen, from 0 for the binder itself. */
  selectedCollection: textChild('SelectedCollection', integer),
  /** Whether each folder shows how many items it holds. */
  subdocumentCounts: yes('SubdocumentCounts'),
  /** The IDs of the items shown open. */
  expandedItems: optionalList('ExpandedItems', itemId),
  /** The IDs of the items selected. */
  selection: optionalList('Selection', itemId),
  /** The sort order of the search results. */
  searchResultsSort: child(
    element('SearchResultsSort', {
      /** The order of titles: `Ascending` or `Descending`. */
      titles: attribute('Titles', string),
      /** The order of dates: `Ascending` or `Descending`. */
      dates: attribute('Dates', string),
      /** What the results sort by, or `None` for binder order. */
      sort: text(string),
      /** The attributes the model does not read, kept as they were. */
      kept: keptBesideText,
    }),
  ),
  kept,
});

const inspector = element('Inspector', {
  /** Whether the inspector shows. */
  show: attribute('Show', yesNo),
  /** Which of its panes shows, such as `Notes`. */
  view: attribute('View', string),
  /** Whether the bookmarks pane shows the project's bookmarks rather than the item's. */
  showProjectBookmarks: yes('ShowProjectBookmarks'),
  /** Whether the similar texts show. */
  showSimilarTexts: yes('ShowSimilarTexts'),
  /** The sections shown collapsed, such as `CustomMetaData`. */
  collapse: repeated(textElement('Collapse', string)),
  /** Footnote numbers in the footnotes pane. */
  footnoteNumbers: child(
    element('FootnoteNumbers', {
      /** Scrivener's `Prompt` choice for the numbers, kept as Scrivener wrote it. */
      prompt: attribute('Prompt', yesNo),
      /** Whether they show. */
      on,
      /** The attributes the model does not read, kept as they were. */
      kept: keptBesideText,
    }),
  ),
  kept,
});

const labels = element('Labels', {
  /** Label colours in the binder. */
  binder: child(
    element('Binder', {
      /** Whether the colour fills the whole row. */
      fullWidth: attribute('FullWidth', yesNo),
      /** Whether the binder shows them. */
      on,
      /** The attributes the model does not read, kept as they were. */
      kept: keptBesideText,
    }),
  ),
  /** Whether icons take their label's colour. */
  icons: yes('Icons'),
  /** Whether index cards take their label's colour. */
  indexCards: yes('IndexCards'),
  /** Whether outliner rows take their label's colour. */
  outlinerRows: yes('OutlinerRows'),
  /** Whether titles in Scrivenings take their label's colour. */
  scriveningsTitles: yes('ScriveningsTitles'),
  kept,
});

const corkboards = element('Corkboards', {
  /** Whether cards show their label's colour. */
  labelIndicators: yes('LabelIndicators'),
  /** Whether cards show their status as a stamp. */
  stamps: yes('Stamps'),
  /** Whether cards show their keywords. */
  keywords: yes('Keywords'),
  /** Card numbers. */
  numbers: child(
    element('Numbers', {
      /** Whether numbering starts again in each group. */
      restart: attribute('Restart', yesNo),
      /** Whether cards show numbers. */
      on,
      /** The attributes the model does not read, kept as they were. */
      kept: keptBesideText,
    }),
  ),
  /** Whether cards on a freeform corkboard snap to a grid. */
  snapToGrid: yes('SnapToGrid'),
  /** Whether cards with no synopsis show faded. */
  blankCardsAsGhosts: yes('BlankCardsAsGhosts'),
  kept,
});

const textSettings = element('Text', {
  /** Whether the format bar shows. */
  showFormatBar: yes('ShowFormatBar'),
  /** Whether the text runs vertically. */
  useVerticalLayout: yes('UseVerticalLayout'),
  /** Whether Scrivenings show each item's title. */
  showScriveningsTitles: yes('ShowScriveningsTitles'),
  /** Whether spaces, tabs and returns show as marks. */
  showInvisibles: yes('ShowInvisibles'),
  /** Which revision colour new typing takes, or `0` for none. */
  revisionMode: textChild('RevisionMode', integer),
  /** Spelling and grammar checks, and smart punctuation. */
  textChecking: child(
    element('TextChecking', {
      /** Whether Scrivener checks spelling as you type. */
      spelling: yes('Spelling'),
      /** Whether Scrivener checks grammar as you type. */
      grammar: yes('Grammar'),
      /** Whether straight quotes become curly. */
      smartQuotes: yes('SmartQuotes'),
      /** Whether double hyphens become dashes. */
      smartDashes: yes('SmartDashes'),
      kept,
    }),
  ),
  kept,
});

const fullScreen = element('FullScreen', {
  /** Whether the ruler shows. */
  showRuler: yes('ShowRuler'),
  /** Page view, and whether its pages face. */
  pageLayout: child(pageLayout),
  /** Whether the line that the person types stays at one height on the screen. */
  typewriterScrolling: yes('TypewriterScrolling'),
  kept,
});

const editors = element('Editors', {
  /** Which editor has the focus: `Editor1` or `Editor2`. */
  primary: attribute('Primary', string),
  /** The first editor. */
  editor1: child(editor('Editor1')),
  /** The second editor, shown when the editor is split. */
  editor2: child(editor('Editor2')),
  kept,
});

/** The `Settings/ui-common.xml` file. */
export const uiStateFile = element('UIStates', {
  /** The binder. */
  binder: child(binder),
  /** The inspector. */
  inspector: child(inspector),
  /** How the editor is split: `None`, `Vertical` or `Horizontal`. */
  split: word('Split'),
  /** Which editor a binder selection opens in, such as `Current`. */
  binderAffects: word('BinderAffects'),
  /** Where label colours show. */
  labels: child(labels),
  /** What corkboard cards show. */
  corkboards: child(corkboards),
  /** How text shows in every editor. */
  text: child(textSettings),
  /** The keywords window. */
  projectKeywords: child(
    element('ProjectKeywords', {
      /** The IDs of the keywords shown open. */
      expandedItems: optionalList('ExpandedItems', itemId),
      kept,
    }),
  ),
  /** Composition mode. */
  fullScreen: child(fullScreen),
  /** The two editors of a split. */
  editors: child(editors),
  kept,
});
