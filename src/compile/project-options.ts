/**
 * The project's compile options, as `Settings/compile.xml` holds them: what the compile panel's
 * options tab sets, and the PDF, script and ebook options, with the codec of each.
 */
import {
  attribute,
  child,
  element,
  decimal,
  integer,
  optionalAttribute,
  optionalChild,
  optionalTextChild,
  string,
  text,
  textChild,
  yesNo,
} from '../xml/xml-codec.ts';
import { keptField } from '../xml/xml-kept.ts';
import type { Keeps } from '../xml/xml-kept.ts';
import { onOff, yesOnlyAttribute } from '../xml/xml-values.ts';
import type { Switch } from '../xml/xml-values.ts';

/** The project's PDF options: the cover and image compression. */
export interface PdfSettings extends Keeps {
  /** The cover image, and how far it bleeds past the page. */
  cover: Keeps & {
    /** The cover image's source. */
    source?: string;
    /** How far the cover bleeds past the page's edge. */
    bleed: number;
    /** The unit of the bleed. */
    bleedUnits: string;
  };
  /** How the compile compresses images. */
  compression: Keeps & {
    /** Whether the compile compresses images. */
    enabled: boolean;
    /** How the compile reduces image resolution, as Scrivener names the choice. */
    imageResolutionCompressionType: string;
    /** The images' resolution, in dots per inch. */
    imageResolution: number;
    /**
     * The compression's quality, from 0 to 1. It is missing where the LaTeX starter leaves it
     * out, and the compile does not read it.
     */
    compressionQuality?: number;
  };
}

/** The project's options for script outputs, such as Final Draft and Fountain. */
export interface ScriptwritingSettings extends Keeps {
  /** Whether the compile takes titles. */
  includeTitles: boolean;
  /** Whether the compile takes synopses, as scene summaries. */
  includeSynopses: boolean;
  /** Whether comments and annotations become script notes. */
  commentsAsScriptNotes: boolean;
}

/** The project's ebook options: where the book opens, its cover and its contents. */
export interface ProjectEbookSettings extends Keeps {
  /** Whether the book opens at the first section after the front matter. */
  startAfterFrontMatter: boolean;
  /** The ebook's cover. */
  cover: Keeps & {
    /** The cover image, by its source. */
    imageDocument: Keeps & {
      /** The image's source. */
      source: string;
    };
    /** The cover page's title. */
    title: string;
    /** The cover written as an SVG page. */
    svg: Keeps & {
      /** The SVG's width. */
      width: number;
      /** The SVG's height. */
      height: number;
      /** The SVG itself. */
      content: string;
    };
  };
  /** The table of contents. */
  toc: Keeps & {
    /** How many heading levels the contents Pandoc makes takes in. */
    pandocDepth: number;
    /** Whether no entry of the contents nests. */
    flat: boolean;
    /** The contents page written as HTML. */
    html: Keeps & {
      /** Whether the compile makes the page. */
      generate: boolean;
      /** Whether the entries at the top of the contents are bold. */
      boldTopLevel: boolean;
      /** The page's title. */
      title: string;
    };
  };
}

/**
 * Convert rich text to MultiMarkdown: `convert` ticks it, and `doNotEscape` clears its Escape
 * special characters, which is ticked when missing.
 */
export interface RichTextConversion extends Keeps {
  /** Whether the compile converts rich text to MultiMarkdown. */
  convert: boolean;
  /** Whether the compile leaves Markdown's punctuation in the text unescaped. */
  doNotEscape?: boolean;
}

/**
 * The compile's options, from the compile panel's options tab. A template may leave out the
 * resampling, PDF, script and ebook options, which the compile does not read.
 */
export interface ProjectOptions extends Keeps {
  /** Whether the compile leaves out linked comments. */
  removeComments?: boolean;
  /** Whether the compile leaves out inline annotations. */
  removeAnnotations?: boolean;
  /** Whether the compile leaves out footnotes. */
  removeFootnotes?: boolean;
  /** Whether the compile resamples images, and to what resolution. */
  resampleImages?: Keeps & {
    /** The resolution, in dots per inch. */
    dpi: number;
    /** Whether the compile resamples images. */
    resample: boolean;
  };
  /** Whether the compile leaves out struck-through text. */
  deleteStruckThroughText?: boolean;
  /** Whether the whitespace at the end of each document's text goes. */
  removeTrailingWhitespace?: Switch;
  /** Whether the compile removes links and keeps their text. */
  removeHyperlinks?: boolean;
  /** The links back to the project. */
  links?: Keeps & {
    /** Each section starts with a link to its item in Scrivener. */
    insertBackLinks?: boolean;
    /** Each section starts with the ID of its item, in place of the link. */
    plainTextBackLinks?: boolean;
  };
  /** Convert rich text to MultiMarkdown, and whether it escapes Markdown's punctuation. */
  convertRichTextToMmd?: RichTextConversion;
  /** Treat "Preserve Formatting" as raw markup, for a conversion of rich text. */
  treatPreservedAsRaw?: boolean;
  /** Whether the compile writes tables and lists as MultiMarkdown. */
  convertTablesAndListsToMmd?: boolean;
  /** Whether the compile writes links as MultiMarkdown. */
  convertLinksToMmd?: boolean;
  /** The PDF options. */
  pdf?: PdfSettings;
  /** The options for script outputs. */
  scriptwriting?: ScriptwritingSettings;
  /** The ebook options. */
  ebook?: ProjectEbookSettings;
}

const pdf = element<PdfSettings>('PDF', {
  cover: child(
    element<PdfSettings['cover']>('Cover', {
      source: optionalAttribute('Source', string),
      bleed: attribute('Bleed', decimal),
      bleedUnits: attribute('BleedUnits', string),
      kept: keptField(),
    }),
  ),
  compression: child(
    element<PdfSettings['compression']>('Compression', {
      enabled: attribute('Enabled', yesNo),
      imageResolutionCompressionType: textChild('ImageResolutionCompressionType', string),
      imageResolution: textChild('ImageResolution', integer),
      compressionQuality: optionalTextChild('CompressionQuality', decimal),
      kept: keptField(),
    }),
  ),
  kept: keptField(),
});

const scriptwriting = element<ScriptwritingSettings>('Scriptwriting', {
  includeTitles: textChild('IncludeTitles', yesNo),
  includeSynopses: textChild('IncludeSynopses', yesNo),
  commentsAsScriptNotes: textChild('CommentsAsScriptNotes', yesNo),
  kept: keptField(),
});

const ebook = element<ProjectEbookSettings>('Ebook', {
  startAfterFrontMatter: textChild('StartAfterFrontMatter', yesNo),
  cover: child(
    element<ProjectEbookSettings['cover']>('Cover', {
      imageDocument: child(
        element<ProjectEbookSettings['cover']['imageDocument']>('ImageDocument', {
          source: attribute('Source', string),
          kept: keptField(),
        }),
      ),
      title: textChild('Title', string),
      svg: child(
        element<ProjectEbookSettings['cover']['svg']>('SVG', {
          width: attribute('Width', integer),
          height: attribute('Height', integer),
          content: text(string, true),
          kept: keptField({ text: true }),
        }),
      ),
      kept: keptField(),
    }),
  ),
  toc: child(
    element<ProjectEbookSettings['toc']>('TOC', {
      flat: yesOnlyAttribute('FlatNCX'),
      pandocDepth: attribute('PandocDepth', integer),
      html: child(
        element<ProjectEbookSettings['toc']['html']>('HTML', {
          generate: yesOnlyAttribute('Generate'),
          boldTopLevel: yesOnlyAttribute('BoldTopLevel'),
          title: textChild('Title', string),
          kept: keptField(),
        }),
      ),
      kept: keptField(),
    }),
  ),
  kept: keptField(),
});

/** Reads and writes the `Options` element of the compile settings. */
export const projectOptions = element<ProjectOptions>('Options', {
  removeComments: optionalTextChild('RemoveComments', yesNo),
  removeAnnotations: optionalTextChild('RemoveAnnotations', yesNo),
  removeFootnotes: optionalTextChild('RemoveFootnotes', yesNo),
  resampleImages: optionalChild(
    element<ProjectOptions['resampleImages']>('ResampleImages', {
      dpi: attribute('DPI', integer),
      resample: text(yesNo),
      kept: keptField({ text: true }),
    }),
  ),
  deleteStruckThroughText: optionalTextChild('DeleteStruckThroughText', yesNo),
  removeTrailingWhitespace: optionalTextChild('RemoveTrailingWhitespace', onOff),
  removeHyperlinks: optionalTextChild('RemoveHyperlinks', yesNo),
  convertRichTextToMmd: optionalChild(
    element<RichTextConversion>('ConvertRichTextToMMD', {
      doNotEscape: optionalAttribute('DoNotEscape', yesNo),
      convert: text(yesNo),
      kept: keptField({ text: true }),
    }),
  ),
  convertTablesAndListsToMmd: optionalTextChild('ConvertTablesAndListToMMD', yesNo),
  convertLinksToMmd: optionalTextChild('ConvertLinksToMMD', yesNo),
  treatPreservedAsRaw: optionalTextChild('TreatPFAsRawMarkup', yesNo),
  links: optionalChild(
    element<NonNullable<ProjectOptions['links']>>('Links', {
      insertBackLinks: optionalTextChild('InsertBackLinks', yesNo),
      plainTextBackLinks: optionalTextChild('PlainTextBackLinks', yesNo),
      kept: keptField(),
    }),
  ),
  pdf: optionalChild(pdf),
  scriptwriting: optionalChild(scriptwriting),
  ebook: optionalChild(ebook),
  kept: keptField(),
});
