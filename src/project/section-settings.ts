/**
 * The settings that apply to a whole compile, which a section copy can't carry: what the copy
 * tells of where the source and the target have them otherwise, each by its key, its label and its
 * value on both sides.
 */
import { readCompileChoices } from '../compile/compile-choices.ts';
import type { CompileChoices } from '../compile/compile-choices.ts';
import type { CompileFilter } from '../compile/compile-settings.ts';
import { listFormats } from '../compile/compile-format.ts';
import { lastUsedFormat } from '../compile/format-request.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { readFormatDesign } from '../compile/format-design.ts';
import type { FormatDesign } from '../compile/format-design.ts';
import type { Project } from './project.ts';
import { lookOf, MEANINGS } from './section-looks.ts';
import type { MeaningLost } from './section-looks.ts';

/** The design's choices that name a format style, which two formats compare by its name. */
export type StyleChoice = 'blockQuoteStyle' | 'codeBlockStyle' | 'codeSpanStyle' | 'captionStyle';

/** A filter on a label, status or collection, which names the entry by its ID. */
export type ListFilter = Extract<
  CompileFilter,
  {
    /** What the filter matches on: a label, a status or a collection. */
    field: 'label' | 'status' | 'collection';
  }
>;

/**
 * A filter on a label, status or collection, by the entry's name. Each project numbers its own
 * lists, so two projects share an entry's name where its IDs differ.
 */
export type NamedFilter = Omit<ListFilter, 'value'> & {
  /** The name of the label, status or collection. */
  name: string;
};

/**
 * The compile panel's choices of what a compile converts and removes. A filter on a label, status
 * or collection goes by the entry's name. A filter on a custom field, or on an ID the project's
 * list does not have, stays as it is.
 */
export type PanelSettings = Omit<
  CompileChoices,
  'projectTitle' | 'abbreviatedTitle' | 'author' | 'forename' | 'surname' | 'metadata' | 'filter'
> & {
  /**
   * The filter on what the compile takes. A filter on a label, status or collection goes by the
   * entry's name. A filter on a custom field, or on an ID the project's list does not have, stays.
   */
  filter?: NamedFilter | CompileFilter;
};

/** A compile format's own settings besides its name, layouts and styles, each style by its name. */
export type FormatSettings = Omit<FormatDesign, 'name' | 'layouts' | 'styles' | StyleChoice> &
  Record<StyleChoice, string | undefined>;

/** A project's settings that reach every section of its compile. */
export interface SectionSettings {
  /** The compile panel's choices of what a compile converts and removes. */
  panel: PanelSettings;
  /** The own settings of the compile format that the project's compile uses. */
  format: FormatSettings;
}

/** Where a setting is: the compile panel, or the compile format. */
export type SettingPlace = 'compile panel' | 'compile format';

/** A setting that reaches every section, which the source and the target have otherwise. */
export interface SettingDiffering {
  /** Where the setting is. */
  place: SettingPlace;
  /** Its key among the compile panel's choices, or in the format's design. */
  key: string;
  /** Its label. */
  label: string;
  /** Its value in the source. */
  source: unknown;
  /** Its value in the target. */
  target: unknown;
}

/** The entries of the project's list that a filter on a label, status or collection names. */
function entriesOf(project: Project, field: ListFilter['field']): { id: string; name: string }[] {
  if (field === 'label') {
    return project.labelSettings.labels;
  }
  if (field === 'status') {
    return project.statusSettings.statuses;
  }
  return project.collections.map(({ id, title }) => ({ id, name: title }));
}

/** A filter by the name of the entry it names, where the project's list has it. */
function namedFilter(project: Project, filter: CompileFilter): NamedFilter | CompileFilter {
  if (filter.field === 'custom' || filter.field === 'selection') {
    return filter;
  }
  const { value, ...rest } = filter;
  const name = entriesOf(project, filter.field).find(({ id }) => id === value)?.name;
  return name === undefined ? filter : { ...rest, name };
}

/**
 * The project's own filter for a filter of the panel's settings, which may come from another
 * project: one by name takes the ID of the project's entry of that name.
 *
 * @param project - The project whose lists name the entry.
 * @param filter - The filter, as `PanelSettings` holds it.
 * @returns The filter. None for no filter, or for a name the project's list does not have.
 */
export function filterIn(
  project: Project,
  filter: NamedFilter | CompileFilter | undefined,
): CompileFilter | undefined {
  if (filter === undefined || !('name' in filter)) {
    return filter;
  }
  const { name, ...rest } = filter;
  const id = entriesOf(project, filter.field).find((entry) => entry.name === name)?.id;
  return id === undefined ? undefined : { ...rest, value: id };
}

/** The compile panel's choices that name the project, not what its sections compile to. */
function panelSettings(project: Project): PanelSettings {
  const {
    projectTitle: _title,
    abbreviatedTitle: _abbreviated,
    author: _author,
    forename: _forename,
    surname: _surname,
    metadata: _metadata,
    filter,
    ...panel
  } = readCompileChoices(project);
  return filter ? { ...panel, filter: namedFilter(project, filter) } : panel;
}

/** A format's own settings besides its layouts and styles, each style it names by its name. */
function formatSettings(found: FoundFormat): FormatSettings {
  const { name: _name, layouts: _layouts, styles, ...rest } = readFormatDesign(found);
  const named = (id: string) => styles.find((style) => style.id === id)?.name;
  return {
    ...rest,
    blockQuoteStyle: named(rest.blockQuoteStyle),
    codeBlockStyle: named(rest.codeBlockStyle),
    codeSpanStyle: named(rest.codeSpanStyle),
    captionStyle: named(rest.captionStyle),
  };
}

/**
 * A project's settings that reach every section of its compile, in a compile format.
 *
 * @param project - The project.
 * @param format - The compile format its compile uses. None for a project never compiled.
 * @returns The settings, or none without a format.
 */
export function sectionSettings(
  project: Project,
  format: FoundFormat | undefined,
): SectionSettings | undefined {
  return format && { panel: panelSettings(project), format: formatSettings(format) };
}

/**
 * A project's settings that reach every section of its compile, in the compile format it last
 * used.
 *
 * @param project - The project.
 * @returns The settings. None for a project never compiled, or whose last used format it does not
 *   hold.
 */
export async function lastUsedSettings(project: Project): Promise<SectionSettings | undefined> {
  const last = lastUsedFormat(project);
  if (last === undefined) {
    return undefined;
  }
  const formats = await listFormats(project);
  return sectionSettings(
    project,
    formats.find((format) => format.id === last.id),
  );
}

/**
 * The compile panel's settings by their labels, one name for one thing. Replacements takes the
 * label of the Replacements tab.
 */
const PANEL_LABELS: Record<keyof PanelSettings, string> = {
  scope: 'Take from the Draft',
  treatAsComplete: 'Treat compile group as complete manuscript',
  includeGroupText: 'Include text of containing group',
  includeSelectionDescendants: 'Include subdocuments',
  filter: 'Filter',
  removeComments: 'Remove comments',
  removeAnnotations: 'Remove annotations',
  removeFootnotes: 'Remove footnotes',
  deleteStruckThrough: 'Delete struck-through text',
  removeTrailingWhitespace: 'Remove trailing whitespace from documents',
  insertBackLinks: 'Insert links back to Scrivener in each section',
  plainBackLinks: 'Insert unique document identifiers only',
  removeHyperlinks: 'Remove links',
  convertRichText: 'Write rich text as MultiMarkdown',
  escapeSpecialCharacters: 'Escape special characters',
  preserveAsRaw: 'Treat "Preserve Formatting" as raw markup',
  convertLists: 'Write tables and lists as MultiMarkdown',
  convertLinks: 'Write links as MultiMarkdown',
  replacements: 'Replacements',
};

/**
 * A compile format's settings by their labels, one name for one thing. These take the labels of
 * Scrivener's format panes: Separators, Convert to plain text, Replacements and the metadata.
 */
const FORMAT_LABELS: Record<keyof FormatSettings, string> = {
  folderSeparators: 'Separators for folders',
  textSeparators: 'Separators for documents',
  removeSmartPunctuation: 'Remove smart punctuation',
  plainTextConversion: 'Convert to plain text',
  outlineIndent: 'Add indent per outline level',
  outlineIndentPoints: 'Indent of each outline level',
  usePandocSyntax: 'Use Pandoc syntax',
  addClosingHashes: 'Close titles with hashes',
  notesBeforeText: 'Put notes before the text',
  includeSubtitles: 'Insert subtitles between text elements',
  placeholderTitles: 'Include placeholder titles for untitled items',
  plainPlaceholderTitles: 'Do not add prefix or suffix to placeholder titles',
  updateTitleLinks: "Give links to a section its title's prefix",
  titleLinksPrefixOnly: 'Links use title prefixes only',
  titleLinksExcludeSuffix: 'Do not include title suffixes in updated links',
  titleLinksOverrideSeparator: 'Override title prefix separator in links',
  titleLinksSeparator: 'Prefix separator',
  titleLinksNewlinesOnly: 'Only override prefixes containing return characters',
  titleLinksSuffixOpen: 'Suffix enclosing markers: before the suffix',
  titleLinksSuffixClose: 'Suffix enclosing markers: after the suffix',
  blockQuoteStyle: 'Block quote',
  codeBlockStyle: 'Code block',
  codeSpanStyle: 'Code span',
  captionStyle: 'Caption',
  annotationPrefix: 'Before an annotation',
  annotationSuffix: 'After an annotation',
  useCommentFormat: 'Use format for comments',
  commentTemplate: 'How the compile writes a comment',
  latexDocumentClass: 'LaTeX document class',
  latexHeader: 'LaTeX Header',
  latexBeginDocument: 'LaTeX Begin Document',
  latexFooter: 'LaTeX Footer',
  countMainText: 'Count the main text',
  excludeFrontMatter: 'Exclude front matter from the counts',
  excludeBackMatter: 'Exclude back matter from the counts',
  superscriptOrdinals: 'Superscript ordinals in titles, synopses & metadata',
  htmlAnnotations: 'Convert annotations to HTML-style text',
  postProcess: 'Post-process on command-line',
  postProcessRuns: 'Post-process on command-line: Script or Path',
  postProcessScript: 'Post-process on command-line: Script',
  postProcessShell: 'Post-process on command-line: Shell',
  postProcessPath: 'Post-process on command-line: Path',
  postProcessArguments: 'Post-process on command-line: Arguments',
  postProcessEnvironment: 'Post-process on command-line: Environment',
  documentPrefix: 'Document prefix',
  documentSuffix: 'Document suffix',
  countAllText: 'Statistics: Include all text',
  countNotes: 'Statistics: Only include: Notes',
  countFootnotes: 'Statistics: Count footnotes',
  countSynopses: 'Statistics: Only include: Synopses',
  countAnnotations: 'Statistics: Count comments and annotations',
  countWithoutSpaces: 'Statistics: Do not count spaces in character counts',
  replacements: 'Replacements',
  metadata: 'Metadata',
  projectMetadataAt: "Metadata: where the project's metadata goes",
};

/** The settings of one place whose values differ, in the order of their labels. */
function differing<Settings extends object>(
  place: SettingPlace,
  labels: Record<keyof Settings, string>,
  source: Settings,
  target: Settings,
): SettingDiffering[] {
  return Object.entries<string>(labels).flatMap(([key, label]) => {
    const [was, now]: unknown[] = [Reflect.get(source, key), Reflect.get(target, key)];
    return lookOf(was) === lookOf(now) ? [] : [{ place, key, label, source: was, target: now }];
  });
}

/**
 * The settings that reach every section, which a copy can't carry, that the source and the target
 * have otherwise: the compile panel's choices of what a compile converts and removes, and the
 * format's own settings besides its layouts and styles. The function leaves out a style setting
 * whose meaning `lost` already tells of.
 *
 * @param source - The source's settings, none for a project never compiled.
 * @param target - The target's settings, none for a project never compiled.
 * @param lost - The meanings the copy already tells of.
 * @returns Each setting that differs, the compile panel's first. None when a side has no settings,
 *   or the settings agree.
 */
export function settingsDiffering(
  source: SectionSettings | undefined,
  target: SectionSettings | undefined,
  lost: MeaningLost[],
): SettingDiffering[] {
  if (!source || !target) {
    return [];
  }
  const told = new Set<string>(
    MEANINGS.flatMap(([, meaning, setting]) =>
      setting !== undefined && lost.some((held) => held.meaning === meaning) ? [setting] : [],
    ),
  );
  return [
    ...differing('compile panel', PANEL_LABELS, source.panel, target.panel),
    ...differing('compile format', FORMAT_LABELS, source.format, target.format).filter(
      ({ key }) => !told.has(key),
    ),
  ];
}
