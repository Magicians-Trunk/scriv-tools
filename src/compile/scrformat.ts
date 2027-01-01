/**
 * A compile format, its `.scrformat` file read whole: what it compiles to, its section layouts,
 * separators and styles, the MultiMarkdown and comment settings, and its settings for other
 * outputs, so that the library can write it back as Scrivener writes it.
 */
import { replacements } from './replacements.ts';
import type { HeldReplacement } from './replacements.ts';
import { withFont } from '../document/document.ts';
import type { DocumentText } from '../document/document.ts';
import { LAYOUT_PARTS } from './layout-styles.ts';
import { font, formatStyle, sectionLayout, separatorChoices } from './scrformat-layouts.ts';
import type {
  LayoutFormatting,
  FormatStyleModel,
  FontChoice,
  SectionLayoutModel,
  SeparatorChoices,
} from './scrformat-layouts.ts';
import type {
  EbookSettings,
  FootnoteSettings,
  PageLayout,
  PageSettings,
  PrintPdf,
  RtfSettings,
  ScriptFormats,
  Statistics,
} from './output-settings.ts';
import {
  ebookSettings,
  footnoteSettings,
  pageLayout,
  pageSettings,
  printPdf,
  rtfSettings,
  scriptFormats,
  statistics,
} from './scrformat-output.ts';
import { keptField } from '../xml/xml-kept.ts';
import type { Keeps } from '../xml/xml-kept.ts';
import {
  attribute,
  child,
  decimal,
  element,
  integer,
  list,
  newUnread,
  optionalAttribute,
  optionalChild,
  optionalTextChild,
  optionalList,
  string,
  text,
  textChild,
  textElement,
  yesNo,
} from '../xml/xml-codec.ts';
import { refuseUnwritable } from '../xml/xml-characters.ts';
import { writeXmlOver } from '../xml/xml-respelled.ts';
import { writeXml } from '../xml/xml-write.ts';
import { parseXml } from '../xml/xml.ts';
import { comments, mmd, postProcessing, transformations } from './scrformat-parts.ts';
import type {
  CommentSettings,
  MmdSettings,
  PostProcessing,
  Transformations,
} from './scrformat-parts.ts';
import type { Codec, XmlNode } from '../xml/xml-codec.ts';
import { childUnless, onOff } from '../xml/xml-values.ts';
import type { Switch } from '../xml/xml-values.ts';

/** Everything in a `.scrformat` file. */
export interface Scrformat extends Keeps {
  /** The format's name. */
  name: string;
  /** The format's ID. */
  id: string;
  /** The file types the format compiles to, such as `mmd`. */
  supportedTypes: string[];
  /** Its section layouts. */
  sectionLayouts: SectionLayoutModel[];
  /** The order of a layout's parts, and their headings. */
  formattingOptions?: Keeps & {
    /** A layout's notes come before its text instead of after it. */
    notesBeforeText: boolean;
    /** Each included part has a heading: `**Synopsis**`, `**Notes**`, `**Text**`. */
    includeSubtitles: boolean;
    /** An untitled item takes the name that the binder shows. */
    placeholderTitles?: boolean;
    /** An untitled item takes no title prefix or suffix. */
    plainPlaceholderTitles?: boolean;
  };
  /** The default separators. */
  separatorSettings: Keeps & {
    /** The separators for folders. */
    folderSeparators: SeparatorChoices;
    /** The separators for documents. */
    textSeparators: SeparatorChoices;
    /** The font custom separators take. */
    font?: FontChoice;
  };
  /** Its styles. */
  styles?: FormatStyleModel[];
  /** How document links to a section name its title (Document Title Links). */
  titleLinks?: Keeps & {
    /** Whether links take the title's prefix and suffix. */
    updateLinksWithPrefixAndSuffix?: Keeps & {
      /** Only the prefix. */
      prefixOnly?: boolean;
      /** Updated links leave the title suffix out. */
      excludeSuffix?: boolean;
      /** Whether links take them at all. */
      update: boolean;
    };
    /** The separator between the prefix and the title in a link. */
    prefixSeparator?: Keeps & {
      /** Scrivener's `Override` choice, kept as written. */
      override?: boolean;
      /** Scrivener's `NewlinesOnly` choice, kept as written. */
      newlinesOnly?: boolean;
      /** The separator. */
      text: string;
    };
    /** The text around the title suffix in a link. */
    suffixMarkers?: Keeps & {
      /** Before the suffix. */
      open?: string;
      /** After the suffix. */
      close?: string;
    };
  };
  /** Page layout, for print formats. */
  pageLayout?: PageLayout;
  /** The transformations, such as the removal of smart punctuation. */
  transformations?: Transformations;
  /** The format's replacements. */
  replacements: HeldReplacement[];
  /** The statistics the format adds. */
  statistics?: Statistics;
  /** How tables compile. */
  tables?: Keeps & {
    /** Tables as images. */
    convertToImages: Keeps & {
      /** The widest an image may be. */
      maxWidth?: number;
      /** Whether tables become images. */
      convert: boolean;
    };
    /** Stitch together adjacent tables if possible. */
    stitchTables?: Keeps & {
      /** Whether the compile joins tables with nothing between them. */
      stitch: Switch;
      /** Insert blank row between stitched-together tables, as an attribute. */
      blankRowBetween?: Switch;
    };
    /** Insert blank row between stitched-together tables, as an element. */
    blankRowBetween?: Switch;
  };
  /** How footnotes and comments compile. */
  footnotesAndComments?: Keeps & {
    /** Footnotes. */
    footnotes?: FootnoteSettings;
    /** Comments and annotations. */
    comments?: CommentSettings;
  };
  /** Page settings, for print formats. */
  pageSettings?: PageSettings;
  /** Print and PDF settings. */
  printPdf?: PrintPdf;
  /** RTF settings. */
  rtf?: RtfSettings;
  /** Script settings. */
  scriptFormats?: ScriptFormats;
  /** HTML settings. */
  html?: Keeps & {
    /** The body in a centred table. */
    useCenteredBodyTable: Keeps & {
      /** The table's width. */
      width?: number;
      /** Whether the body sits in it. */
      use: boolean;
    };
    /** How wide the compile writes a full-page image. */
    fullPageImageWidth: number;
  };
  /** Plain text settings. */
  plainText?: Keeps & {
    /** The file extension, such as `txt`. */
    extension: string;
  };
  /** MultiMarkdown settings: metadata, the styles given its meanings, and Pandoc. */
  mmd?: MmdSettings;
  /** Ebook settings. */
  ebook?: EbookSettings;
  /** A script or command run over the compiled file. */
  postProcessing?: PostProcessing;
}

export const scrformat: Codec<Scrformat> = element<Scrformat>('CompileFormat', {
  name: attribute('Name', string),
  id: attribute('ID', string),
  supportedTypes: list('SupportedTypes', textElement('Type', string)),
  sectionLayouts: list('SectionLayouts', sectionLayout),
  formattingOptions: optionalChild(
    element<NonNullable<Scrformat['formattingOptions']>>('FormattingOptions', {
      placeholderTitles: optionalTextChild('IncludePlaceholderTitles', yesNo),
      plainPlaceholderTitles: optionalTextChild('PlaceholderTitlesOmitPrefixAndSuffix', yesNo),
      notesBeforeText: textChild('NotesBeforeText', yesNo),
      includeSubtitles: textChild('IncludeSubtitles', yesNo),
      kept: keptField(),
    }),
  ),
  separatorSettings: child(
    element<Scrformat['separatorSettings']>('SeparatorSettings', {
      folderSeparators: child(element<SeparatorChoices>('FolderSeparators', separatorChoices)),
      textSeparators: child(element<SeparatorChoices>('TextSeparators', separatorChoices)),
      font: optionalChild(font('Font')),
      kept: keptField(),
    }),
  ),
  styles: optionalList('Styles', formatStyle),
  titleLinks: optionalChild(
    element<NonNullable<Scrformat['titleLinks']>>('TitleLinks', {
      updateLinksWithPrefixAndSuffix: optionalChild(
        element<Keeps & { prefixOnly?: boolean; excludeSuffix?: boolean; update: boolean }>(
          'UpdateLinksWithPrefixAndSuffix',
          {
            prefixOnly: optionalAttribute('PrefixOnly', yesNo),
            excludeSuffix: optionalAttribute('ExcludeSuffix', yesNo),
            update: text(yesNo),
            kept: keptField({ text: true }),
          },
        ),
      ),
      prefixSeparator: optionalChild(
        element<Keeps & { override?: boolean; newlinesOnly?: boolean; text: string }>(
          'PrefixSeparator',
          {
            override: optionalAttribute('Override', yesNo),
            newlinesOnly: optionalAttribute('NewlinesOnly', yesNo),
            text: text(string, true),
            kept: keptField({ text: true }),
          },
        ),
      ),
      suffixMarkers: optionalChild(
        element<Keeps & { open?: string; close?: string }>('SuffixMarkers', {
          open: optionalTextChild('Open', string, true),
          close: optionalTextChild('Close', string, true),
          kept: keptField(),
        }),
      ),
      kept: keptField(),
    }),
  ),
  pageLayout: optionalChild(pageLayout),
  transformations: optionalChild(transformations),
  replacements,
  statistics: optionalChild(statistics),
  tables: optionalChild(
    element<NonNullable<Scrformat['tables']>>('Tables', {
      stitchTables: optionalChild(
        element<Keeps & { stitch: Switch; blankRowBetween?: Switch }>('StitchTables', {
          blankRowBetween: optionalAttribute('BlankRowBetween', onOff),
          stitch: text(onOff),
          kept: keptField({ text: true }),
        }),
      ),
      convertToImages: child(
        element<Keeps & { maxWidth?: number; convert: boolean }>('ConvertToImages', {
          maxWidth: optionalAttribute('MaxWidth', decimal),
          convert: text(yesNo),
          kept: keptField({ text: true }),
        }),
      ),
      blankRowBetween: optionalTextChild('BlankRowBetween', onOff),
      kept: keptField(),
    }),
  ),
  footnotesAndComments: optionalChild(
    element<NonNullable<Scrformat['footnotesAndComments']>>('FootnotesAndComments', {
      footnotes: optionalChild(footnoteSettings),
      comments: optionalChild(comments),
      kept: keptField(),
    }),
  ),
  pageSettings: optionalChild(pageSettings),
  printPdf: optionalChild(printPdf),
  rtf: optionalChild(rtfSettings),
  scriptFormats: optionalChild(scriptFormats),
  html: optionalChild(
    element<NonNullable<Scrformat['html']>>('HTML', {
      useCenteredBodyTable: child(
        element<Keeps & { width?: number; use: boolean }>('UseCenteredBodyTable', {
          width: optionalAttribute('Width', integer),
          use: text(yesNo),
          kept: keptField({ text: true }),
        }),
      ),
      fullPageImageWidth: childUnless('FullPageImageWidth', integer, 0),
      kept: keptField(),
    }),
  ),
  plainText: optionalChild(
    element<Keeps & { extension: string }>('PlainText', {
      extension: textChild('Extension', string),
      kept: keptField(),
    }),
  ),
  mmd: optionalChild(mmd),
  ebook: optionalChild(ebookSettings),
  postProcessing: optionalChild(postProcessing),
  kept: keptField(),
});

/**
 * A compile format as its `.scrformat` file, as Scrivener writes it.
 *
 * @throws {@link EditError} On a character that XML forbids.
 */
export function writeScrformat(format: Scrformat): string {
  return writeXml(writableNode(format));
}

/**
 * A compile format as its `.scrformat` file, over the text that it was read from: each line of a
 * setting that does not change stays as that text spells it.
 *
 * @throws {@link EditError} On a character that XML forbids.
 */
export function writeScrformatOver(source: string, format: Scrformat): string {
  const read = scrformat.read(parseXml(source, scrformat.name, scrformat.ordered)!, newUnread());
  return writeXmlOver(source, scrformat.write(read), writableNode(format));
}

/** A part of a format that holds a text, with the text in a font. */
const partInFont = <T extends { document: DocumentText }>(part: T): T => ({
  ...part,
  document: withFont(part.document),
});

/** A layout's samples of its parts, each in a font. */
function formattingInFont(formatting: LayoutFormatting): LayoutFormatting {
  const inFont = { ...formatting };
  for (const part of LAYOUT_PARTS) {
    const sample = inFont[part];
    if (sample) {
      inFont[part] = partInFont(sample);
    }
  }
  return inFont;
}

/**
 * A format with each of its texts in a font, where it has none: Scrivener ignores a style with no
 * font. The font is the one that Scrivener gives such a text in a format, whatever the project's is.
 * A style with no words gets none, since the compile then keeps the editor's spacing for its text.
 */
function formatInFont(format: Scrformat): Scrformat {
  const { sectionLayouts, styles, ebook } = format;
  return {
    ...format,
    ...(ebook ? { ebook: { ...ebook, baseFormat: withFont(ebook.baseFormat) } } : {}),
    sectionLayouts: sectionLayouts.map((layout) => ({
      ...layout,
      ...(layout.prefix ? { prefix: partInFont(layout.prefix) } : {}),
      ...(layout.suffix ? { suffix: partInFont(layout.suffix) } : {}),
      ...(layout.formatting ? { formatting: formattingInFont(layout.formatting) } : {}),
    })),
    ...(styles
      ? {
          styles: styles.map((style) =>
            style.format ? { ...style, format: withFont(style.format) } : style,
          ),
        }
      : {}),
  };
}

/** A format as the element to write, with a font in each text, and only characters that XML allows. */
function writableNode(format: Scrformat): XmlNode {
  const node = scrformat.write(formatInFont(format));
  refuseUnwritable(node);
  return node;
}
