import { settingStop } from './register/setting-stop.ts';
import { sampleSpacing, spacingOf } from './sample-spacing.ts';
import type { ParagraphSpacing } from './sample-spacing.ts';
import { layoutLines } from './layout-lines.ts';
import type { LayoutLine } from './layout-lines.ts';
import type { UnlistedInLayout } from './compile-render.ts';
import { ownBlocks } from './own-blocks.ts';
import type { OwnBlocks } from './own-blocks.ts';
import type { MissingImage } from '../document/compiled-images.ts';
import type { Mark } from '../rtf/bound-marks.ts';
import type { MarkupNode, StyleMarker } from '../rtf/markup.ts';
import { layoutStyles } from './layout-styles.ts';
import type { PartStyles } from './layout-styles.ts';
import type {
  FormatLetterCase,
  LayoutTitles,
  SectionLayoutModel,
  Separator,
  SeparatorChoices,
} from './scrformat-layouts.ts';
import type { PartLeftOut } from './format-left-out.ts';
import { isForLatex, MULTIMARKDOWN } from './file-type.ts';
import type { FileType } from './file-type.ts';
import { readPlaceholders } from './placeholder-syntax.ts';
import type { PlaceholderPart } from './placeholder-syntax.ts';
import { UnsupportedError } from '../project/unsupported.ts';

/** An empty line between sections, and a page break, in MultiMarkdown. */
export const BLANK_LINE = '\n\n';

/** A single return between sections, which the compile writes by what follows it. */
export const SINGLE_RETURN = '\n';

/** A hard line break: two spaces that end the line, then a single return. */
export const HARD_BREAK = `  ${SINGLE_RETURN}`;

/** The line of a page break in Markdown. */
const PAGE_BREAK = '----';

/** The line of a page break for LaTeX, which MultiMarkdown passes through to it. */
const LATEX_PAGE_BREAK = '`\\newpage`{=latex}';

/** A page break between sections, on a line of its own, in the Markdown of a file type. */
export const pageBreakOf = (type: FileType): string =>
  `${BLANK_LINE}${isForLatex(type) ? LATEX_PAGE_BREAK : PAGE_BREAK}${BLANK_LINE}`;

/** The text placed between two sections. */
export interface Separators {
  /** Between an item and one of another kind before it. */
  before: string;
  /** Between two items of this kind. */
  between: string;
  /** Replaces whichever separator follows the item, when set. */
  after?: string;
}

/** The letter case a title takes. Markdown has no small capitals: they come out as capitals. */
export type LetterCase = Exclude<FormatLetterCase, 'SmallCaps'>;

/** How a layout writes titles. */
export interface TitleOptions {
  /** The prefix in its case, but for its placeholders, whose values take it later. */
  prefix: PlaceholderPart[];
  /** Written after the title, in its case, as the prefix is. */
  suffix: PlaceholderPart[];
  /** The letter case of the title's prefix. */
  prefixCase: LetterCase;
  /** The letter case of the title's suffix. */
  suffixCase: LetterCase;
  /** The prefix as typed, for links that name the title. */
  typedPrefix: PlaceholderPart[];
  /** The suffix as typed. */
  typedSuffix: PlaceholderPart[];
  /**
   * True: the title prefix sits inside the hashes, as part of the heading. False: it sits outside
   * them, directly against the heading ("Place prefix/suffix inside hashes", on by default). The
   * inverse of the format XML's `HashesInside`.
   */
  prefixInsideHashes: boolean;
  /**
   * True: the title suffix sits inside the hashes, as part of the heading. False: it sits outside
   * them, directly against the heading ("Place prefix/suffix inside hashes", on by default). The
   * inverse of the format XML's `HashesInside`.
   */
  suffixInsideHashes: boolean;
  /** "Number of hashes". Left out, it is one per level. With 0, the title is not a heading. */
  hashCount?: number;
  /** The letter case of the title itself. */
  titleCase: LetterCase;
  /** The title runs into the text on the same line. */
  runIn: boolean;
}

/** A section layout, as the compile reads it: what a section shows of an item, and how. */
export interface SectionLayout {
  /** The layout's ID, by which the project assigns it to section types. */
  id: string;
  /** The layout's name, as the compile panel shows it. */
  name: string;
  /** The section starts with the item's title. */
  includeTitles: boolean;
  /** The section holds the item's text. */
  includeText: boolean;
  /** The section holds the item's synopsis. */
  includeSynopsis: boolean;
  /** The section holds the item's notes. */
  includeNotes: boolean;
  /** The section holds the item's metadata. */
  includeMetadata: boolean;
  /** How the layout writes the title. */
  titles: TitleOptions;
  /** The prefix, a line for each paragraph. */
  prefixLines: LayoutLine[];
  /** The suffix, a line for each paragraph. */
  suffixLines: LayoutLine[];
  /** What the prefix's text binds to: its document links, its images and its lists. */
  prefixMarks?: readonly Mark[];
  /** What the suffix's text binds to. */
  suffixMarks?: readonly Mark[];
  /** The prefix, where it holds lists, tables, links, pictures or styles, until its render. */
  prefixBlocks?: OwnBlocks;
  /** The suffix, likewise. */
  suffixBlocks?: OwnBlocks;
  /** The prefix starts with a list or a table, with no paragraph break before it. */
  prefixStartsWithBlock?: true | undefined;
  /** A list or a table ends the prefix. */
  prefixEndsWithBlock?: true | undefined;
  /** The suffix starts with a list or a table, with no paragraph break before it. */
  suffixStartsWithBlock?: true | undefined;
  /** The suffix where it starts with a list and runs on into the text before it. */
  suffixInText?: Pick<SectionLayout, 'suffixLines' | 'suffixMarks'> | undefined;
  /** The images that the prefix and the suffix name, and whose files are not there. */
  ownMissing?: readonly MissingImage[];
  /** The styles that the prefix and the suffix use, and the format does not have. */
  ownUnlisted?: readonly UnlistedInLayout[];
  /** The spacing of the prefix's last paragraph, which a paragraph it runs into takes. */
  prefixSpacing: ParagraphSpacing;
  /** The paragraph style that the prefix's last paragraph starts in. */
  prefixStyle?: string;
  /** The prefix comes after the title rather than before it. */
  prefixAfterTitle: boolean;
  /** The suffix waits until after the item's subdocuments. */
  suffixAfterSubdocuments: boolean;
  /** A table of contents leaves out its sections: Hide entry in HTML table of contents. */
  hideInContents: boolean;
  /** The text's first words, set in capitals. */
  uppercasedWords: number;
  /** Replaces each empty line in the text, when set. */
  blankLineSeparator: string;
  /** An empty line in a paragraph style stays empty: Ignore blank lines using styles. */
  ignoreStyledBlankLines: boolean;
  /** The layout's own separators. Missing when it uses the format's defaults. */
  separators?: Separators;
  /** The format styles that the layout puts its parts in. */
  styles: PartStyles;
  /** The paragraph spacing the layout's overridden formatting gives text in no style. */
  textSpacing?: ParagraphSpacing;
  /** The paragraph spacing of the title. */
  titleSpacing?: ParagraphSpacing;
  /** The paragraph spacing of each subtitle. */
  subtitleSpacing?: ParagraphSpacing;
  /** The paragraph spacing the layout's overridden formatting gives notes in no style. */
  notesSpacing?: ParagraphSpacing;
  /** What the layout sets that the compile goes on without. */
  leftOut?: readonly PartLeftOut[];
}

/**
 * The layout the compile reads from a format's layout, its styles named by `styleName`, for a file type.
 */
export function readLayout(
  layout: SectionLayoutModel,
  styleName: (id: string) => string,
  type: FileType = MULTIMARKDOWN,
): SectionLayout {
  const { name, include = {}, prefix, suffix, separators } = layout;
  const result: SectionLayout = {
    id: layout.id,
    name,
    includeTitles: include.titles === true,
    includeText: include.text === true,
    includeSynopsis: include.synopses === true,
    includeNotes: include.notes === true,
    includeMetadata: include.metadata === true,
    titles: readTitles(layout.titles, name),
    styles: layoutStyles(layout.formatting, styleName),
    prefixLines: prefix ? layoutLines(prefix.document) : [],
    prefixSpacing: {},
    suffixLines: suffix ? layoutLines(suffix.document) : [],
    prefixAfterTitle: prefix?.afterTitle === true,
    suffixAfterSubdocuments: suffix?.afterSubdocs === true,
    hideInContents: layout.hideInToc === true,
    uppercasedWords: layout.uppercasedFirstWords ?? 0,
    blankLineSeparator: layout.blankLineSeparator?.text ?? '',
    ignoreStyledBlankLines: layout.blankLineSeparator?.skipStyles === true,
  };
  const lastOfPrefix = prefix?.document.paragraphs.at(-1);
  if (lastOfPrefix) {
    result.prefixSpacing = spacingOf(lastOfPrefix);
    const opened = lastOfPrefix.content.find(isParagraphStyle);
    if (opened) {
      result.prefixStyle = styleName(prefix!.document.styleIds[opened.index]!);
    }
  }
  const spacingIn = (part: 'title' | 'subtitles') => {
    const sample = layout.formatting?.[part];
    return sample && sampleSpacing(sample.document);
  };
  const titleSpacing = spacingIn('title');
  if (titleSpacing) {
    result.titleSpacing = titleSpacing;
  }
  const subtitleSpacing = spacingIn('subtitles');
  if (subtitleSpacing) {
    result.subtitleSpacing = subtitleSpacing;
  }
  const prefixBlocks = prefix && ownBlocks(prefix.document, 'prefix', styleName);
  const suffixBlocks = suffix && ownBlocks(suffix.document, 'suffix', styleName);
  if (prefixBlocks) {
    result.prefixBlocks = prefixBlocks;
  }
  if (suffixBlocks) {
    result.suffixBlocks = suffixBlocks;
  }
  // Scrivener 3.5.2 reads a layout with no separators as one with its own single returns.
  if (!separators) {
    result.separators = { before: SINGLE_RETURN, between: SINGLE_RETURN };
  } else if (!separators.useDefault) {
    result.separators = readSeparators(separators, type);
  }
  // When the layout overrides formatting, all text but styled text takes the sample's formatting.
  // "Convert to plain text" turns its spacing into empty lines.
  const overridden = (part: 'text' | 'notes') => {
    const sample = layout.formatting?.override ? layout.formatting[part] : undefined;
    return sample && sampleSpacing(sample.document);
  };
  const textSpacing = overridden('text');
  if (textSpacing) {
    result.textSpacing = textSpacing;
  }
  const notesSpacing = overridden('notes');
  if (notesSpacing) {
    result.notesSpacing = notesSpacing;
  }
  return result;
}

/** Whether a piece of markup starts a paragraph style. */
const isParagraphStyle = (node: MarkupNode): node is StyleMarker =>
  node.kind === 'style' && node.scope === 'paragraph' && !node.closing;

/** The case a layout names, as Markdown can write it. */
function letterCase(written: string | undefined, layout: string): LetterCase {
  if (written === undefined || written === 'Normal') {
    return 'Normal';
  }
  if (written === 'Uppercase' || written === 'SmallCaps') {
    return 'Uppercase';
  }
  if (written === 'Lowercase') {
    return written;
  }
  throw new UnsupportedError(
    `section layout "${layout}" title case ${written}`,
    `Set the title case of section layout "${layout}" to Normal, Uppercase or Lowercase`,
  );
}

/** Text in a letter case. */
export function inCase(text: string, letters: LetterCase = 'Normal'): string {
  if (letters === 'Uppercase') {
    return text.toUpperCase();
  }
  return letters === 'Lowercase' ? text.toLowerCase() : text;
}

/** A title's prefix or suffix in its case: its text parts only, as a placeholder's value takes it later. */
function casedParts(parts: PlaceholderPart[], letters: LetterCase): PlaceholderPart[] {
  if (letters === 'Normal') {
    return parts;
  }
  return parts.map((part) =>
    part.kind === 'text' ? { kind: 'text', text: inCase(part.text, letters) } : part,
  );
}

function readTitles(titles: LayoutTitles | undefined, layout: string): TitleOptions {
  const prefixCase = letterCase(titles?.prefix?.case, layout);
  const suffixCase = letterCase(titles?.suffix?.case, layout);
  // The format holds them as text, which the layout reads once into parts.
  const typedPrefix = readPlaceholders(titles?.prefix?.text ?? '');
  const typedSuffix = readPlaceholders(titles?.suffix?.text ?? '');
  const options: TitleOptions = {
    prefix: casedParts(typedPrefix, prefixCase),
    suffix: casedParts(typedSuffix, suffixCase),
    prefixCase,
    suffixCase,
    typedPrefix,
    typedSuffix,
    prefixInsideHashes: titles?.prefix?.hashesInside !== true,
    suffixInsideHashes: titles?.suffix?.hashesInside !== true,
    titleCase: letterCase(titles?.titleCase, layout),
    runIn: titles?.runInHead === true,
  };
  if (titles?.mmdHashCount !== undefined) {
    options.hashCount = titles.mmdHashCount;
  }
  return options;
}

/**
 * A separator's text. A page break is the line that `pageBreakOf` gives for the file type, and custom
 * text sits on its own line.
 */
function separatorText({ type, text }: Separator, fileType: FileType): string {
  if (type === 'Single') {
    return SINGLE_RETURN;
  }
  if (type === 'Double') {
    return BLANK_LINE;
  }
  if (type === 'PageBreak') {
    return pageBreakOf(fileType);
  }
  if (type === 'Custom') {
    return `\n${text}\n`;
  }
  throw new UnsupportedError(
    `separator type ${type}`,
    "Choose another separator in the format's Separators pane",
  );
}

/** The separators the compile writes for a file type, from a layout's or the format's choices. */
export function readSeparators(choices: SeparatorChoices, type: FileType): Separators {
  const separators: Separators = {
    before: separatorText(choices.before, type),
    between: separatorText(choices.between, type),
  };
  if (choices.afterOverride.use) {
    separators.after = separatorText(choices.afterOverride, type);
  }
  return separators;
}

/**
 * The format's own section layout of that ID. The compile stops on a layout that only Scrivener
 * holds, which the format does not write out.
 */
export function formatLayout(
  layouts: ReadonlyMap<string, SectionLayout>,
  layoutId: string,
): SectionLayout {
  const layout = layouts.get(layoutId);
  if (!layout) {
    throw settingStop(
      'section-types/layout',
      `the section layout ${layoutId}, which the format does not hold`,
      "Give the section type one of the format's own layouts, with `scriv-tools format assign`",
    );
  }
  return layout;
}
