/**
 * Scrivener's steps of the compile: what each step holds as settings, whether it runs back, and the
 * order that Scrivener runs them in. The settings of each step but Source live in the project.
 */
import { z } from 'zod';
import { sourceSettings } from './source-settings.ts';
import type { StepType } from './step-types.ts';
import { compileFilterSchema, compileScopeSchema } from '../compile/compile-settings.ts';
import type { CompileSettings, FormatAssignment } from '../compile/compile-settings.ts';
import type { CompileFormat, FormatStyle } from '../compile/compile-format.ts';
import type { MetadataEntry } from '../project/metadata.ts';
import type { Placeholder, PlaceholderPart } from '../compile/placeholder-syntax.ts';
import { replacementSchema } from '../compile/replacements.ts';
import type { Separators } from '../compile/section-layout.ts';
import type { TextOptions } from '../document/document-text.ts';

/** Text, or a placeholder whose argument holds text and placeholders of its own. */
const placeholderPart: z.ZodType<PlaceholderPart> = z.lazy(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('text'), text: z.string() }),
    placeholder,
  ]),
);

const placeholder = z.object({
  kind: z.literal('placeholder'),
  name: z.string(),
  separator: z.enum([':', '#']).optional(),
  argument: z.array(placeholderPart),
  slashes: z.number().int().nonnegative(),
}) satisfies z.ZodType<Placeholder>;

const metadataEntry = z.object({
  /** The key, such as `Title`. */
  key: z.string(),
  /** The value, such as `<$projecttitle>`, as parts. */
  value: z.array(placeholderPart),
}) satisfies z.ZodType<MetadataEntry>;

const separators = z.object({
  /** Between an item and one of another kind before it. */
  before: z.string(),
  /** Between two items of this kind. */
  between: z.string(),
  /** Replaces whichever separator follows the item, when set. */
  after: z.string().optional(),
}) satisfies z.ZodType<Separators>;

const formatStyle = z.object({
  /** Written before the styled text. */
  prefix: z.string(),
  /** Written after the styled text. */
  suffix: z.string(),
  /** Inserted at the start of every non-empty line in the style's range. */
  paraPrefix: z.string(),
  /** Inserted at the end of every non-empty line in the style's range. */
  paraSuffix: z.string().optional(),
  /** The bold and italics of the style's own formatting, which the conversion of rich text writes. */
  look: z
    .object({
      /** The text is bold. */
      bold: z.literal(true).optional(),
      /** The text is in italics. */
      italic: z.literal(true).optional(),
    })
    .optional(),
  /** The compile leaves out the styled text. */
  deleteText: z.boolean(),
  /** A paragraph style that sets no character attributes (`Type="Para"`). */
  paragraphOnly: z.boolean(),
  /** A character style (`Type="Char"`), which writes no paragraph prefix. */
  characterOnly: z.literal(true).optional(),
  /** Treat as raw markup: a conversion of rich text leaves the styled text as it is. */
  rawMarkup: z.boolean(),
  /**
   * The paragraph spacing of the style's own formatting, for a paragraph style that has one: it
   * takes the place of the editor's.
   */
  spacing: z
    .object({
      /** The space before each paragraph, in twips. */
      spaceBefore: z.number().optional(),
      /** The space after each paragraph, in twips. */
      spaceAfter: z.number().optional(),
    })
    .optional(),
}) satisfies z.ZodType<FormatStyle>;

/** No settings: the step does what the steps around it give it. */
const none = z.object({});

/** What the compile takes: the Contents tab's settings, and the format's front and back matter. */
const contentsSettings = z.object({
  /** The items a compile takes. */
  scope: compileScopeSchema,
  /** "Include text of containing group": a container's own text comes first. The Draft has none. */
  includeGroupText: z.boolean(),
  /** "Treat compile group as complete manuscript", for a container or a collection. */
  treatAsComplete: z.boolean(),
  /** "Include subdocuments": a selection takes the items inside the selected ones. */
  includeSelectionDescendants: z.boolean(),
  /** The compile's contents filter, which leaves out items with a value. */
  filter: compileFilterSchema.optional(),
  /** The binder ID of the folder the format adds as front matter. */
  frontMatter: z.string().optional(),
  /** The binder ID of the folder the format adds as back matter, after the Draft. */
  backMatter: z.string().optional(),
}) satisfies z.ZodType<
  Pick<
    CompileSettings,
    'scope' | 'includeGroupText' | 'treatAsComplete' | 'includeSelectionDescendants' | 'filter'
  > &
    Pick<FormatAssignment, 'frontMatter' | 'backMatter'>
>;

/** One section type's branch: the section type, by ID, and the layout the format gives it. */
const layoutSettings = z.object({
  /** The section type's ID. */
  sectionType: z.string(),
  /** The layout's ID, `AS-IS` for Scrivener's As-Is, or none for no layout. */
  layout: z.string().optional(),
  /** The layout writes text of its own around the item's text, as `writesOwnText` gives it. */
  ownText: z.boolean().optional(),
  /** No document takes the section type, so the compile writes nothing by it. */
  unused: z.boolean().optional(),
});

/** How each style comes out, by the style's name, and the styles with a MultiMarkdown meaning. */
const stylesSettings = z.object({
  /** Each style's compile settings, by the style's name. */
  styles: z.record(z.string(), formatStyle),
  /** The style whose paragraphs become block quotes. */
  blockQuoteStyle: z.string().optional(),
  /** The style whose paragraphs become code blocks. */
  codeBlockStyle: z.string().optional(),
  /** The style whose text becomes code spans. */
  codeSpanStyle: z.string().optional(),
  /** The style whose paragraphs become image and table captions. */
  captionStyle: z.string().optional(),
}) satisfies z.ZodType<
  Pick<CompileFormat, 'blockQuoteStyle' | 'codeBlockStyle' | 'codeSpanStyle' | 'captionStyle'>
>;

/** What the compile keeps of the text, and converts to MultiMarkdown: the Options tab. */
const optionsSettings = z.object({
  /** Whether the compile writes tables and lists as MultiMarkdown. */
  convertLists: z.boolean(),
  /** Whether the compile writes links as MultiMarkdown links. */
  convertLinks: z.boolean(),
  /** Whether the compile leaves out inline annotations. */
  removeAnnotations: z.boolean(),
  /** Whether the compile leaves out linked comments. */
  removeComments: z.boolean(),
  /** Whether the compile leaves out footnotes. */
  removeFootnotes: z.boolean(),
  /** Whether the compile leaves out struck-through text. */
  deleteStruckThrough: z.boolean(),
  /** Whether the whitespace at the end of a document's text goes. */
  removeTrailingWhitespace: z.boolean().optional(),
  /** Convert rich text to MultiMarkdown, when it is on. */
  richText: z
    .object({
      /** Whether the compile escapes Markdown's punctuation in the text. */
      escape: z.boolean(),
      /** Whether text in Preserve Formatting stays as typed, as raw markup. */
      preservedRaw: z.boolean().optional(),
    })
    .optional(),
}) satisfies z.ZodType<TextOptions>;

/** An ordered list of replacements, each row with its own switch, `ignore`. */
const replacementsSettings = z.object({
  /** The replacements, in the order they run. */
  rows: z.array(replacementSchema),
});

/** Whether the compile takes the smart punctuation out of the text. */
const punctuationSettings = z.object({
  /** Curly quotes, dashes and ellipses become plain text. */
  removeSmartPunctuation: z.boolean(),
}) satisfies z.ZodType<Pick<CompileFormat, 'removeSmartPunctuation'>>;

/** The names for placeholders, and the project's block at the top of the output. */
const metadataSettings = z.object({
  /** The project's title, for `<$projecttitle>`. */
  projectTitle: z.string(),
  /** The project's short title, for `<$abbr_projecttitle>`. */
  abbreviatedTitle: z.string(),
  /** The first author's name, for `<$author>`. */
  author: z.string(),
  /** The author's forename, for `<$forename>`. */
  forename: z.string(),
  /** The author's surname, for `<$surname>`. */
  surname: z.string(),
  /** The MultiMarkdown metadata block, each value read once into text and placeholders. */
  metadata: z.array(metadataEntry),
  /** The compile writes a metadata block, from the format, the settings or a metadata document. */
  block: z.boolean().optional(),
  /**
   * Writes Pandoc's syntax: the metadata as a YAML block between `---` lines, its keys in
   * lowercase, and links to headings by their anchors.
   */
  usePandocSyntax: z.boolean(),
}) satisfies z.ZodType<
  Pick<
    CompileSettings,
    'projectTitle' | 'abbreviatedTitle' | 'author' | 'forename' | 'surname' | 'metadata'
  > &
    Pick<CompileFormat, 'usePandocSyntax'>
>;

/** How Write joins the sections, and the custom field that splits them into many files. */
const writeSettings = z.object({
  /** What goes before and between folders. */
  folderSeparators: separators,
  /** What goes before and between documents. */
  textSeparators: separators,
  /** The project's TargetFile field, whose values name the files, or none for one file. */
  targetFileField: z.string().optional(),
}) satisfies z.ZodType<Pick<CompileFormat, 'folderSeparators' | 'textSeparators'>>;

/**
 * Whether a step runs back, from the compiled text to the project: `both` ways, with nothing
 * lost; `part` of what it writes; or `one-way` only, since what it writes says nothing of what it
 * read. Uncompile follows a change back through the steps that run back.
 */
export type RunsBack = 'both' | 'part' | 'one-way';

/** The parts that one step holds and runs as one, and why they are one step. */
export interface StepParts {
  /** The types of the parts, in the order they run in the step. */
  parts: readonly string[];
  /** Why the parts are one step, for an editor to show on it. */
  why: string;
}

/** One type of step: the schema of its settings, and whether it runs back. */
export interface StepDefinition<
  Settings extends z.ZodObject = z.ZodObject,
> extends Partial<StepParts> {
  /** The schema of the step's settings. */
  settings: Settings;
  /** Whether the step runs back, from the compiled text to the project. */
  runsBack: RunsBack;
}

/** A step, with the exact schema of its settings. */
const stepOf = <Settings extends z.ZodObject>(
  settings: Settings,
  runsBack: RunsBack,
): StepDefinition<Settings> => ({ settings, runsBack });

/**
 * The parts of the render, in the order they run. The render reads them all at once. A layout part
 * is one section type's branch, so the render holds one for each section type in use.
 */
export const RENDER_PARTS = ['contents', 'section-types', 'layout', 'styles', 'options'] as const;

/**
 * Every step, in the order Scrivener's compile runs them. The parts of the render, `RENDER_PARTS`,
 * come first. Placeholders run twice: once before the replacements, and again after them for the
 * placeholders that the replacements wrote.
 */
export const STEP_CATALOG = {
  /** Reads the project. Its `rules` classify the Markdown files that an ingest takes in. */
  source: stepOf(sourceSettings, 'both'),
  /** Chooses what the compile takes: the Contents tab. A part of the render. */
  contents: stepOf(contentsSettings, 'part'),
  /** Gives each document its section type. A part of the render. */
  'section-types': stepOf(none, 'both'),
  /** One section type's branch, which gives the section type its layout. A part of the render. */
  layout: stepOf(layoutSettings, 'part'),
  /** Sets how each style comes out. A part of the render. */
  styles: stepOf(stylesSettings, 'part'),
  /** Sets what the compile keeps of the text: the Options tab. A part of the render. */
  options: stepOf(optionsSettings, 'part'),
  /** Fills in the placeholders. */
  placeholders: stepOf(none, 'one-way'),
  /** Runs the project's replacements, an ordered list of rows. */
  'project-replacements': stepOf(replacementsSettings, 'part'),
  /** Runs the format's replacements, an ordered list of rows. */
  'format-replacements': stepOf(replacementsSettings, 'part'),
  /** Fills in the placeholders that the replacements wrote. */
  'late-placeholders': stepOf(none, 'one-way'),
  /** Takes the smart punctuation out of the text, when its setting is on. */
  punctuation: stepOf(punctuationSettings, 'one-way'),
  /** Gives the names for placeholders, and writes the project's block at the top of the output. */
  metadata: stepOf(metadataSettings, 'part'),
  /** Writes the footnotes. */
  footnotes: stepOf(none, 'both'),
  /** Joins the sections and writes the files. */
  write: stepOf(writeSettings, 'both'),
} as const satisfies Record<StepType, StepDefinition>;

/** A step's settings. */
export type StepSettings<T extends StepType> = z.infer<(typeof STEP_CATALOG)[T]['settings']>;
