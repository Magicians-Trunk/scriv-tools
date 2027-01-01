/** A compile format's section layouts, separators and styles, as its `.scrformat` file holds them. */
import { readDocumentText, rtfText } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { keptField } from '../xml/xml-kept.ts';
import type { Keeps } from '../xml/xml-kept.ts';
import {
  attribute,
  child,
  closedWhenEmpty,
  decimal,
  element,
  integer,
  optionalAttribute,
  optionalChild,
  optionalTextChild,
  string,
  text,
  yesNo,
} from '../xml/xml-codec.ts';
import type { Value } from '../xml/xml-codec.ts';

/** The separators a format writes: a single or double return, a page break, or custom text. */
export const SEPARATOR_TYPES = ['Single', 'Double', 'PageBreak', 'Custom'] as const;

/** A separator's type. See `SEPARATOR_TYPES`. */
export type SeparatorType = (typeof SEPARATOR_TYPES)[number];

/** The letter cases a format writes for a title, its prefix and its suffix. */
export const LETTER_CASES = ['Normal', 'Uppercase', 'SmallCaps', 'Lowercase'] as const;

/** A letter case, as a format writes it. See `LETTER_CASES`. */
export type FormatLetterCase = (typeof LETTER_CASES)[number];

/** A separator: a single or double return, a page break, or custom text. */
export interface Separator extends Keeps {
  /** For an "after" separator: whether the layout uses it, after a layout's items. */
  use?: boolean;
  /** One of `SEPARATOR_TYPES`, as the file holds it. */
  type: string;
  /** A custom separator's text. */
  text: string;
}

/** The separators around a kind of item: before it, between two of it, and after it. */
export interface SeparatorChoices extends Keeps {
  /** Between an item and one of another kind before it. */
  before: Separator;
  /** Between two items of this kind. */
  between: Separator;
  /** Replaces whichever separator follows the item, when used. */
  afterOverride: Separator;
}

/** A layout's separators, which it may take from the format's defaults. */
export interface LayoutSeparators extends SeparatorChoices {
  /**
   * Whether the layout takes the format's default separators instead of its own. When the layout
   * leaves it out, as Scrivener's New Format leaves it on its "New Page" layout, the layout has its
   * own.
   */
  useDefault?: boolean;
}

/** What a layout includes of each item. */
export interface LayoutInclude extends Keeps {
  /** Whether the section starts with the item's title. */
  titles?: boolean;
  /** Whether the section holds the item's synopsis. */
  synopses?: boolean;
  /** Whether the section holds the item's metadata. */
  metadata?: boolean;
  /** Whether the section holds the item's notes. */
  notes?: boolean;
  /** Whether the section holds the item's text. */
  text?: boolean;
}

/** A title's prefix or suffix. */
export interface TitleAddition extends Keeps {
  /** Its letter case, one of `LETTER_CASES`, as the file holds it. */
  case?: string;
  /** Whether the title's hashes sit inside this text, so that it sits outside them. */
  hashesInside?: boolean;
  /** The text, which may hold placeholders. */
  text: string;
}

/** How a layout writes an item's title. */
export interface LayoutTitles extends Keeps {
  /** The title's letter case, one of `LETTER_CASES`, as the file holds it. */
  titleCase?: string;
  /** Whether the title runs into the text on the same line. */
  runInHead?: boolean;
  /** A fixed number of MultiMarkdown hashes, in place of one per level. */
  mmdHashCount?: number;
  /** The prefix and suffix, each outside the title's hashes when the hashes are inside it. */
  prefix?: TitleAddition;
  /** The text written after the title. */
  suffix?: TitleAddition;
}

/**
 * A formatting sample: text in the layout's formatting, as RTF, and the format styles its style
 * markers number, when it has any (`[STYLES]id,…[/STYLES]` before the RTF).
 */
export interface FormattingSample {
  /** The IDs of the format styles the sample's style markers number, in order. */
  styleIds?: string[];
  /** The sample text in the layout's formatting. */
  document: DocumentText;
}

const SAMPLE = /^\[STYLES\]([^[]*)\[\/STYLES\]([\s\S]*)$/;

const sample: Value<FormattingSample> = {
  read: (raw) => {
    const styled = SAMPLE.exec(raw);
    if (!styled) {
      return { document: readDocumentText(raw) };
    }
    return { styleIds: styled[1]!.split(','), document: readDocumentText(styled[2]!) };
  },
  write: ({ styleIds, document }) => {
    const ids = styleIds === undefined ? '' : `[STYLES]${styleIds.join(',')}[/STYLES]`;
    return ids + rtfText.write(document);
  },
};

/**
 * A layout's own prefix or suffix: a document as RTF, with the format styles that its style markers
 * number before it, in the form that the samples of the Formatting tab have.
 */
const ownText: Value<DocumentText> = {
  read: (raw, unread, at) => {
    const { styleIds = [], document } = sample.read(raw, unread, at);
    return { ...document, styleIds };
  },
  write: ({ styleIds, ...document }) =>
    sample.write({
      ...(styleIds.length > 0 ? { styleIds } : {}),
      document: { ...document, styleIds: [] },
    }),
};

/** The formatting a layout gives each part of a section. */
export interface LayoutFormatting extends Keeps {
  /** Whether the layout overrides the text's formatting with its own. */
  override?: boolean;
  /** Whether an ebook takes the format's base formatting instead of the layout's. */
  ebooksUseBaseFormatting?: boolean;
  /** Which first-line indents the compile removes, as Scrivener names the choice. */
  flattenIndents?: string;
  /** The title's formatting. */
  title?: FormattingSample;
  /** The title prefix's formatting. */
  titlePrefix?: FormattingSample;
  /** The title suffix's formatting. */
  titleSuffix?: FormattingSample;
  /** The metadata's formatting. */
  metadata?: FormattingSample;
  /** The synopsis's formatting. */
  synopsis?: FormattingSample;
  /** The notes' formatting. */
  notes?: FormattingSample;
  /** The text's formatting. */
  text?: FormattingSample;
  /** The formatting of the headings above each included part. */
  subtitles?: FormattingSample;
  /** Whether centred and right-aligned paragraphs keep their alignment when overridden. */
  preserveUncommonAlignment?: boolean;
  /** Whether the text keeps its own tabs and indents when overridden. */
  preserveTabsAndIndents?: boolean;
}

/** Where a section starts on a printed page. */
export interface RectoVersoControl extends Keeps {
  /** Which side of a spread the section starts on, and whether that is on. */
  sectionControl?: Keeps & {
    /** The side, as Scrivener names the choice. */
    type: string;
    /** Whether the choice is in use. */
    on: boolean;
  };
  /** Which side of a spread the section after this one starts on, and whether that is on. */
  nextSectionControl?: Keeps & {
    /** The side, as Scrivener names the choice. */
    type: string;
    /** Whether the choice is in use. */
    on: boolean;
  };
}

/** A section layout, as a `.scrformat` file holds it. */
export interface SectionLayoutModel extends Keeps {
  /** The layout's name. */
  name: string;
  /** The layout's ID. */
  id: string;
  /**
   * What the section shows of an item. When the layout leaves it out, as on Scrivener's New Format "Chapter
   * Number" layout, the section shows nothing.
   */
  include?: LayoutInclude;
  /** Whether an RTF compile marks the section's start with a bookmark. */
  rtfBookmark?: boolean;
  /** The empty lines above a section that starts a page. */
  pagePadding?: number;
  /** Replaces each empty line in the text, unless in a style when `skipStyles`. */
  blankLineSeparator?: Keeps & {
    /** The replacement leaves empty lines in a style alone. */
    skipStyles?: boolean;
    /** What replaces each empty line. */
    text: string;
  };
  /** How many of the text's first words show in capitals. */
  uppercasedFirstWords?: number;
  /** How the layout writes the title. */
  titles?: LayoutTitles;
  /** Where the section starts on a printed page. */
  rectoVersoControl?: RectoVersoControl;
  /** The prefix, as RTF, and whether it goes after the title. */
  prefix?: Keeps & {
    /** The prefix comes after the title. */
    afterTitle?: boolean;
    /** The prefix's text. */
    document: DocumentText;
  };
  /** The CSS class an HTML or ebook compile gives the section. */
  cssClassName?: string;
  /** Whether a table of contents leaves out the layout's sections. */
  hideInToc?: boolean;
  /** The suffix, as RTF, and whether it waits for the item's subdocuments. */
  suffix?: Keeps & {
    /** The suffix waits until after the item's subdocuments. */
    afterSubdocs?: boolean;
    /** The suffix's text. */
    document: DocumentText;
  };
  /** The formatting the layout gives each part. */
  formatting?: LayoutFormatting;
  /** The layout's own separators, or that it takes the format's. */
  separators?: LayoutSeparators;
}

/** A format style: its formatting, and what the compile writes around text in it. */
export interface FormatStyleModel extends Keeps {
  /** The style's name, which matches it to the project's style. */
  name: string;
  /** The style's ID. */
  id: string;
  /** What it styles: `Para`, `Char` or `Para+Char`. */
  type: string;
  /** What of the font the style sets: `Size` or `Face+Size`. */
  fontChange?: string;
  /** The style's formatting, as RTF. */
  format?: DocumentText;
  /** The style's first paragraph loses its first-line indent. */
  removeFirstIndent?: boolean;
  /** The name the style takes in the compiled file, in place of its own. */
  overrideName?: string;
  /** Text in the style is the writer's own markup. */
  rawMarkup?: boolean;
  /** The compile leaves out text in the style. */
  deleteText?: boolean;
  /** The paragraph after the style loses its first-line indent. */
  removeNextIndent?: boolean;
  /** Written before text in the style. */
  prefix?: string;
  /** Written after text in the style. */
  suffix?: string;
  /** Written at the start of each line in the style. */
  paraPrefix?: string;
  /** Written at the end of each line in the style. */
  paraSuffix?: string;
}

/** A separator element: its type, and a custom separator's text, as CDATA. */
const separator = (name: string) =>
  element<Separator>(name, {
    use: optionalAttribute('Use', yesNo),
    type: attribute('Type', string),
    text: closedWhenEmpty(string, true),
    kept: keptField({ text: true }),
  });

export const separatorChoices = {
  before: child(separator('Before')),
  between: child(separator('Between')),
  afterOverride: child(separator('AfterOverride')),
  kept: keptField(),
};

const control = (name: string) =>
  element<Keeps & { type: string; on: boolean }>(name, {
    type: attribute('Type', string),
    on: text(yesNo),
    kept: keptField({ text: true }),
  });

const titleAddition = (name: string) =>
  element<TitleAddition>(name, {
    case: optionalAttribute('Case', string),
    hashesInside: optionalAttribute('HashesInside', yesNo),
    text: text(string, true),
    kept: keptField({ text: true }),
  });

const formattingSample = (name: string) => optionalTextChild(name, sample, true);

export const sectionLayout = element<SectionLayoutModel>('Layout', {
  name: attribute('Name', string),
  id: attribute('ID', string),
  include: optionalChild(
    element<LayoutInclude>('Include', {
      titles: optionalAttribute('Titles', yesNo),
      metadata: optionalAttribute('MetaData', yesNo),
      synopses: optionalAttribute('Synopses', yesNo),
      notes: optionalAttribute('Notes', yesNo),
      text: optionalAttribute('Text', yesNo),
      kept: keptField(),
    }),
  ),
  rtfBookmark: optionalTextChild('RTFBookmark', yesNo),
  pagePadding: optionalTextChild('PagePadding', integer),
  blankLineSeparator: optionalChild(
    element<Keeps & { skipStyles?: boolean; text: string }>('BlankLineSeparator', {
      skipStyles: optionalAttribute('SkipStyles', yesNo),
      text: text(string, 'cdataUnlessEmpty'),
      kept: keptField({ text: true }),
    }),
  ),
  uppercasedFirstWords: optionalTextChild('UppercasedFirstWords', integer),
  titles: optionalChild(
    element<LayoutTitles>('Titles', {
      titleCase: optionalTextChild('TitleCase', string),
      runInHead: optionalTextChild('RunInHead', yesNo),
      mmdHashCount: optionalTextChild('MMDHashCount', integer),
      prefix: optionalChild(titleAddition('Prefix')),
      suffix: optionalChild(titleAddition('Suffix')),
      kept: keptField(),
    }),
  ),
  rectoVersoControl: optionalChild(
    element<RectoVersoControl>('RectoVersoControl', {
      sectionControl: optionalChild(control('SectionControl')),
      nextSectionControl: optionalChild(control('NextSectionControl')),
      kept: keptField(),
    }),
  ),
  prefix: optionalChild(
    element<Keeps & { afterTitle?: boolean; document: DocumentText }>('Prefix', {
      afterTitle: optionalAttribute('AfterTitle', yesNo),
      document: text(ownText, true),
      kept: keptField({ text: true }),
    }),
  ),
  cssClassName: optionalTextChild('CSSClassName', string),
  hideInToc: optionalTextChild('HideInToC', yesNo),
  suffix: optionalChild(
    element<Keeps & { afterSubdocs?: boolean; document: DocumentText }>('Suffix', {
      afterSubdocs: optionalAttribute('AfterSubdocs', yesNo),
      document: text(ownText, true),
      kept: keptField({ text: true }),
    }),
  ),
  formatting: optionalChild(
    element<LayoutFormatting>('Formatting', {
      override: optionalAttribute('Override', yesNo),
      ebooksUseBaseFormatting: optionalAttribute('EbooksUseBaseFormatting', yesNo),
      flattenIndents: optionalAttribute('FlattenIndents', string),
      title: formattingSample('Title'),
      titlePrefix: formattingSample('TitlePrefix'),
      titleSuffix: formattingSample('TitleSuffix'),
      metadata: formattingSample('MetaData'),
      synopsis: formattingSample('Synopsis'),
      notes: formattingSample('Notes'),
      text: formattingSample('Text'),
      subtitles: formattingSample('Subtitles'),
      preserveUncommonAlignment: optionalTextChild('PreserveUncommonAlignment', yesNo),
      preserveTabsAndIndents: optionalTextChild('PreserveTabsAndIndents', yesNo),
      kept: keptField(),
    }),
  ),
  separators: optionalChild(
    element<LayoutSeparators>('Separators', {
      useDefault: optionalAttribute('UseDefault', yesNo),
      ...separatorChoices,
    }),
  ),
  kept: keptField(),
});

export const formatStyle = element<FormatStyleModel>('Style', {
  name: attribute('Name', string),
  id: attribute('ID', string),
  type: attribute('Type', string),
  fontChange: optionalAttribute('FontChange', string),
  format: optionalTextChild('Format', rtfText, true),
  removeFirstIndent: optionalTextChild('RemoveFirstIndent', yesNo),
  overrideName: optionalTextChild('OverrideName', string),
  rawMarkup: optionalTextChild('RawMarkup', yesNo),
  deleteText: optionalTextChild('DeleteText', yesNo),
  removeNextIndent: optionalTextChild('RemoveNextIndent', yesNo),
  prefix: optionalTextChild('Prefix', string, true),
  suffix: optionalTextChild('Suffix', string, true),
  paraPrefix: optionalTextChild('ParaPrefix', string, true),
  paraSuffix: optionalTextChild('ParaSuffix', string, true),
  kept: keptField(),
});

/** A font a setting overrides with, by its PostScript name, and its size in points. */
export interface FontChoice extends Keeps {
  /** The size, in points. */
  size: number;
  /** Whether the setting uses the font instead of the text's own. */
  override?: boolean;
  /** The font's PostScript name. */
  name: string;
}

export const font = (name: string) =>
  element<FontChoice>(name, {
    size: attribute('Size', decimal),
    override: optionalAttribute('Override', yesNo),
    name: text(string),
    kept: keptField({ text: true }),
  });
