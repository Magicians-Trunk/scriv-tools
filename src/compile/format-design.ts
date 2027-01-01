/**
 * A compile format's design, as Scrivener's format designer offers it for MultiMarkdown: its
 * section layouts, separators, styles, transformations and comments, read as flat records.
 * `format-edit.ts` changes them.
 */
import { z } from 'zod';
import type { FoundFormat } from './compile-format.ts';
import { replacementRow, replacementSchema } from './replacements.ts';
import { LETTER_CASES } from './scrformat-layouts.ts';
import { separatorsDesign, separatorsDesignSchema } from './separators-design.ts';
import type { FormatStyleModel, SectionLayoutModel } from './scrformat-layouts.ts';
import { STYLE_TYPES, styleTypeSchema } from '../project/project-styles.ts';
import { metadataValueSchema } from './compile-xml.ts';
import { known, noKey } from './schema-refusals.ts';
import {
  countSchema,
  layoutFormattingDesign,
  layoutFormattingDesignSchema,
  spacingDesignSchema,
  styleSpacingDesign,
} from './format-spacing.ts';
import { partStylesDesign, partStylesDesignSchema } from './layout-part-style.ts';
import { designOptionsSchema, readDesignOptions } from './design-options.ts';
import { styleLookDesign, styleLookSchema } from './style-look.ts';
import { readLayout } from './section-layout.ts';
import { layoutText } from './layout-lines.ts';
import {
  afterSeparatorTypeSchema,
  letterCaseSchema,
  separatorTypeSchema,
} from './design-choices.ts';

/**
 * The schema of one section layout, as a person sees it. It takes no key that a layout does not
 * have.
 */
export const layoutDesignSchema = z.strictObject(
  {
    /** The layout's ID. */
    id: z.string(),
    /** The layout's name. */
    name: z.string(),
    /** The section shows the item's title. */
    titles: z.boolean(),
    /** The section shows the item's metadata. */
    metadata: z.boolean(),
    /** The section shows the item's synopsis. */
    synopsis: z.boolean(),
    /** The section shows the item's text. */
    text: z.boolean(),
    /** The section shows the item's notes. */
    notes: z.boolean(),
    /** Written before the title, such as `Chapter <$n>: `. */
    titlePrefix: z.string(),
    /** Written after the title. */
    titleSuffix: z.string(),
    /**
     * True: the title prefix sits inside the hashes, as part of the heading. False: it sits outside
     * them, directly against the heading ("Place prefix/suffix inside hashes", on by default). The
     * inverse of the format XML's `HashesInside`.
     */
    prefixInsideHashes: z.boolean(),
    /**
     * True: the title suffix sits inside the hashes, as part of the heading. False: it sits outside
     * them, directly against the heading ("Place prefix/suffix inside hashes", on by default). The
     * inverse of the format XML's `HashesInside`.
     */
    suffixInsideHashes: z.boolean(),
    /** The letter case of the title. */
    titleCase: letterCaseSchema,
    /** The letter case of the title's prefix. */
    prefixCase: letterCaseSchema,
    /** The letter case of the title's suffix. */
    suffixCase: letterCaseSchema,
    /** The title runs into the text on the same line. */
    runIn: z.boolean(),
    /** "Number of hashes" for a title. When the format leaves it out, it goes By Level, and 0 writes none. */
    hashCount: countSchema.optional(),
    /** The section's prefix, as plain text. */
    prefix: z.string(),
    /** The prefix comes after the title rather than before it. */
    prefixAfterTitle: z.boolean(),
    /** The section's suffix, as plain text. */
    suffix: z.string(),
    /** The suffix waits until after the item's subdocuments. */
    suffixAfterSubdocuments: z.boolean(),
    /** A table of contents leaves out the sections of the layout. */
    hideInContents: z.boolean(),
    /** How many of the text's first words show in capitals. */
    uppercasedWords: countSchema,
    /** Pad top of page: the empty lines at the top of a section that starts a page. */
    pagePadding: countSchema,
    /** Replaces each empty line in the text. */
    blankLine: z.string(),
    /** An empty line in a paragraph style stays empty: Ignore blank lines using styles. */
    ignoreStyledBlankLines: z.boolean(),
    /** The layout has separators of its own, not the format's. */
    ownSeparators: z.boolean(),
    /** The separator before an item of another layout. */
    separatorBefore: separatorTypeSchema,
    /** A custom `separatorBefore`'s text. */
    separatorBeforeText: z.string(),
    /** The separator between two items of this layout. */
    separatorBetween: separatorTypeSchema,
    /** A custom `separatorBetween`'s text. */
    separatorBetweenText: z.string(),
    /** The separator after this layout's items, in place of the next one's, or else `None`. */
    separatorAfter: afterSeparatorTypeSchema,
    /** A custom `separatorAfter`'s text. */
    separatorAfterText: z.string(),
    ...layoutFormattingDesignSchema.shape,
    /** The paragraph style of each part of the layout. */
    partStyles: partStylesDesignSchema,
    /** The character style of each part of the layout. */
    characterStyles: partStylesDesignSchema,
  },
  { error: noKey('a layout') },
);

/** The schema of a layout in a format's design, which can be new, and a copy of another. */
export const heldLayoutSchema = layoutDesignSchema.extend({
  /**
   * The ID of the layout that a new one is a copy of. The copy takes all that the other holds and a
   * design does not show, such as the lists and the tables of its prefix. A layout that the format
   * has already takes nothing by it.
   */
  copyOf: z.string().optional(),
});

/** One section layout, as a person sees it. See `layoutDesignSchema`. */
export type LayoutDesign = z.infer<typeof heldLayoutSchema>;

/**
 * The schema of one format style: what the compile writes around text in it, and the paragraph
 * spacing of its own formatting, when it is a paragraph style that has some. It takes no key that
 * a style does not have.
 */
export const styleDesignSchema = z.strictObject(
  {
    /** The style's ID. */
    id: z.string(),
    /** The style's name, which matches it to the project's style. */
    name: z.string(),
    /** What it styles. */
    type: styleTypeSchema,
    /** Written before text in the style. */
    prefix: z.string(),
    /** Written after text in the style. */
    suffix: z.string(),
    /** Written at the start of each line in the style. */
    paraPrefix: z.string(),
    /** Written at the end of each line in the style. */
    paraSuffix: z.string().optional(),
    /** The compile leaves out text in the style. */
    deleteText: z.boolean(),
    /** Text in the style is the writer's own markup. */
    rawMarkup: z.boolean(),
    ...spacingDesignSchema.shape,
    ...styleLookSchema.shape,
  },
  { error: noKey('a style') },
);

/** One format style. See `styleDesignSchema`. */
export type StyleDesign = z.infer<typeof styleDesignSchema>;

/**
 * The schema of a compile format's design. It takes no key that a design does not have, at any
 * depth, so a misspelt key stops the change in place of changing nothing.
 */
export const formatDesignSchema = z.strictObject(
  {
    /** The format's name. */
    name: z.string(),
    /** Its section layouts. */
    layouts: z.array(heldLayoutSchema),
    /** Its styles. */
    styles: z.array(styleDesignSchema),
    /** The default separators for folders. */
    folderSeparators: separatorsDesignSchema,
    /** The default separators for documents. */
    textSeparators: separatorsDesignSchema,
    /** Curly quotes, dashes and ellipses become plain text. */
    removeSmartPunctuation: z.boolean(),
    /** Writes the metadata as a Pandoc YAML block. */
    usePandocSyntax: z.boolean(),
    /** Titles end with the same hashes they start with: `## Title ##`. */
    addClosingHashes: z.boolean(),
    /** A layout's notes come before its text instead of after it. */
    notesBeforeText: z.boolean(),
    /** Each included part has a heading: `**Synopsis**`, `**Notes**`, `**Text**`. */
    includeSubtitles: z.boolean(),
    /** An item with no title takes the name that the binder shows for it. */
    placeholderTitles: z.boolean(),
    /** An item with no title takes no title prefix or suffix. */
    plainPlaceholderTitles: z.boolean(),
    /** Document links to a section take its title's prefix and suffix. */
    updateTitleLinks: z.boolean(),
    /** Updated links take the title prefix alone. */
    titleLinksPrefixOnly: z.boolean(),
    /** Updated links leave the title suffix out. */
    titleLinksExcludeSuffix: z.boolean(),
    /** Updated links put their own separator between the title prefix and the title. */
    titleLinksOverrideSeparator: z.boolean(),
    /** The separator that updated links put there. */
    titleLinksSeparator: z.string(),
    /** Only line breaks at the end of a title prefix are a separator to replace. */
    titleLinksNewlinesOnly: z.boolean(),
    /** Suffix enclosing markers: written before the title suffix in updated links. */
    titleLinksSuffixOpen: z.string(),
    /** Written after the title suffix in updated links. */
    titleLinksSuffixClose: z.string(),
    /**
     * The styles given MultiMarkdown meanings, by ID, or empty for none: this one's become block
     * quotes.
     */
    blockQuoteStyle: z.string(),
    /** The style for code blocks. */
    codeBlockStyle: z.string(),
    /** The style for code spans. */
    codeSpanStyle: z.string(),
    /** The style for captions. */
    captionStyle: z.string(),
    /** Written before an annotation the compile keeps. */
    annotationPrefix: z.string(),
    /** Written after an annotation the compile keeps. */
    annotationSuffix: z.string(),
    /**
     * Written at the start of a plain-text compile. The format keeps it for every file type, but
     * only plain text has the field.
     */
    documentPrefix: z.string(),
    /** Written at the end of the compile, for every file type. */
    documentSuffix: z.string(),
    /** Statistics, Include all text: every word that a section compiles counts, its title too. */
    countAllText: z.boolean(),
    /** Statistics, Only include, Notes: the notes that a layout writes count. */
    countNotes: z.boolean(),
    /** Statistics, Count footnotes: the text of the footnotes counts. */
    countFootnotes: z.boolean(),
    /** Statistics, Only include, Synopses: the synopses that a layout writes count. */
    countSynopses: z.boolean(),
    /** Statistics, Count comments and annotations: those that the compile keeps count. */
    countAnnotations: z.boolean(),
    /** Statistics, Do not count spaces in character counts. */
    countWithoutSpaces: z.boolean(),
    ...designOptionsSchema.shape,
    /** The format's replacements. */
    replacements: z.array(replacementSchema),
    /** The format's own metadata keys. */
    metadata: z.array(metadataValueSchema),
    /**
     * Where the project's metadata goes among those keys, counted from 0: the marker of the format
     * designer's Metadata pane. A format with no marker writes none of the project's metadata.
     */
    projectMetadataAt: countSchema.optional(),
  },
  { error: noKey('a design') },
);

/** A compile format's design. See `formatDesignSchema`. */
export type FormatDesign = z.infer<typeof formatDesignSchema>;

export const NORMAL_CASE = 'Normal';

export function layoutDesign(model: SectionLayoutModel): LayoutDesign {
  // A design has no use for the names of the styles a layout's formatting gives.
  const layout = readLayout(model, String);
  const { titles } = layout;
  const where = `section layout "${layout.name}"`;
  const separators = separatorsDesign(
    model.separators ?? {
      before: { type: 'Single', text: '' },
      between: { type: 'Single', text: '' },
      afterOverride: { use: false, type: 'Single', text: '' },
    },
    where,
  );
  return {
    id: layout.id,
    name: layout.name,
    titles: layout.includeTitles,
    metadata: layout.includeMetadata,
    synopsis: layout.includeSynopsis,
    text: layout.includeText,
    notes: layout.includeNotes,
    titlePrefix: model.titles?.prefix?.text ?? '',
    titleSuffix: model.titles?.suffix?.text ?? '',
    prefixInsideHashes: titles.prefixInsideHashes,
    suffixInsideHashes: titles.suffixInsideHashes,
    titleCase: known(
      LETTER_CASES,
      model.titles?.titleCase ?? NORMAL_CASE,
      `the title case of ${where}`,
    ),
    prefixCase: known(
      LETTER_CASES,
      model.titles?.prefix?.case ?? NORMAL_CASE,
      `the title prefix case of ${where}`,
    ),
    suffixCase: known(
      LETTER_CASES,
      model.titles?.suffix?.case ?? NORMAL_CASE,
      `the title suffix case of ${where}`,
    ),
    runIn: titles.runIn,
    ...(titles.hashCount === undefined ? {} : { hashCount: titles.hashCount }),
    prefix: layoutText(layout.prefixLines),
    prefixAfterTitle: layout.prefixAfterTitle,
    suffix: layoutText(layout.suffixLines),
    suffixAfterSubdocuments: layout.suffixAfterSubdocuments,
    hideInContents: layout.hideInContents,
    uppercasedWords: layout.uppercasedWords,
    pagePadding: model.pagePadding ?? 0,
    blankLine: layout.blankLineSeparator,
    ignoreStyledBlankLines: layout.ignoreStyledBlankLines,
    ownSeparators: model.separators ? !model.separators.useDefault : false,
    separatorBefore: separators.before,
    separatorBeforeText: separators.beforeText,
    separatorBetween: separators.between,
    separatorBetweenText: separators.betweenText,
    separatorAfter: separators.after,
    separatorAfterText: separators.afterText,
    ...layoutFormattingDesign(model),
    ...partStylesDesign(model),
  };
}

const styleDesign = (style: FormatStyleModel): StyleDesign => ({
  id: style.id,
  name: style.name,
  type: known(STYLE_TYPES, style.type, `the type of format style "${style.name}"`),
  prefix: style.prefix ?? '',
  suffix: style.suffix ?? '',
  paraPrefix: style.paraPrefix ?? '',
  ...(style.paraSuffix ? { paraSuffix: style.paraSuffix } : {}),
  deleteText: style.deleteText === true,
  rawMarkup: style.rawMarkup === true,
  ...styleSpacingDesign(style),
  ...styleLookDesign(style),
});

/** A format's design, from its file. */
export function readFormatDesign({ model }: FoundFormat): FormatDesign {
  const { mmd, transformations, formattingOptions, separatorSettings } = model;
  const comments = model.footnotesAndComments?.comments;
  const metadata = mmd?.metadata ?? [];
  const marker = metadata.findIndex((value) => value.isProjectMetadataPlaceholder);
  return {
    name: model.name,
    layouts: model.sectionLayouts.map(layoutDesign),
    styles: (model.styles ?? []).map(styleDesign),
    folderSeparators: separatorsDesign(separatorSettings.folderSeparators, 'the folders'),
    textSeparators: separatorsDesign(separatorSettings.textSeparators, 'the documents'),
    removeSmartPunctuation: transformations?.removeSmartPunctuation === true,
    usePandocSyntax: mmd?.usePandocSyntax === true,
    addClosingHashes: mmd?.addClosingHashesToTitles === true,
    notesBeforeText: formattingOptions?.notesBeforeText !== false,
    includeSubtitles: formattingOptions?.includeSubtitles === true,
    placeholderTitles: formattingOptions?.placeholderTitles === true,
    plainPlaceholderTitles: formattingOptions?.plainPlaceholderTitles === true,
    updateTitleLinks: model.titleLinks?.updateLinksWithPrefixAndSuffix?.update === true,
    titleLinksPrefixOnly: model.titleLinks?.updateLinksWithPrefixAndSuffix?.prefixOnly === true,
    titleLinksExcludeSuffix:
      model.titleLinks?.updateLinksWithPrefixAndSuffix?.excludeSuffix === true,
    titleLinksOverrideSeparator: model.titleLinks?.prefixSeparator?.override === true,
    titleLinksSeparator: model.titleLinks?.prefixSeparator?.text ?? '',
    titleLinksNewlinesOnly: model.titleLinks?.prefixSeparator?.newlinesOnly === true,
    titleLinksSuffixOpen: model.titleLinks?.suffixMarkers?.open ?? '',
    titleLinksSuffixClose: model.titleLinks?.suffixMarkers?.close ?? '',
    blockQuoteStyle: mmd?.blockQuoteStyleId ?? '',
    codeBlockStyle: mmd?.codeBlockStyleId ?? '',
    codeSpanStyle: mmd?.codeSpanId ?? '',
    captionStyle: mmd?.captionStyleId ?? '',
    annotationPrefix: comments?.annotationPrefix ?? '',
    annotationSuffix: comments?.annotationSuffix ?? '',
    documentPrefix: model.pageLayout?.documentPrefix ?? '',
    documentSuffix: model.pageLayout?.documentSuffix ?? '',
    countAllText: model.statistics?.countAllText === true,
    countNotes: model.statistics?.countNotes === true,
    countFootnotes: model.statistics?.includeFootnotes === true,
    countSynopses: model.statistics?.countSynopses === true,
    countAnnotations: model.statistics?.includeAnnotations === true,
    countWithoutSpaces: model.statistics?.spacesExcludeWhitespace === true,
    ...readDesignOptions(model),
    replacements: model.replacements.map(replacementRow),
    metadata: metadata.flatMap(({ key, value, isProjectMetadataPlaceholder }) =>
      isProjectMetadataPlaceholder ? [] : [{ key: key ?? '', value }],
    ),
    ...(marker < 0 ? {} : { projectMetadataAt: marker }),
  };
}
