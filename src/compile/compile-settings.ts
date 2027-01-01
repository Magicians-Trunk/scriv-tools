import { z } from 'zod';
import { settingStop } from './register/setting-stop.ts';
import type { SettingId } from './register/setting-id.ts';
import { lastUsedFormat } from './format-request.ts';
import { MULTIMARKDOWN } from './file-type.ts';
import type { FileType } from './file-type.ts';
import type { CompileFormat } from './compile-format.ts';
import { compileXml } from './compile-xml.ts';
import type {
  CompileXml,
  Content,
  ContentFilter,
  FormatChoices,
  MetadataValue,
  FrontMatter,
} from './compile-xml.ts';
import { stopOnUnreadSettings } from './register/unread-settings.ts';
import { shapeOf } from '../xml/xml-shape.ts';
import type { TextOptions } from '../document/document-text.ts';
import type { Project } from '../project/project.ts';
import type { Replacement } from './replacements.ts';
import { checkboxValue } from '../project/custom-field-values.ts';
import { stopOnUnknown, UnsupportedError } from '../project/unsupported.ts';
import { readMetadataEntry } from '../project/metadata.ts';
import type { MetadataEntry } from '../project/metadata.ts';
import { readContents } from './table-of-contents.ts';
import { known, noKey } from './schema-refusals.ts';
import type { ContentsSettings } from './table-of-contents.ts';

/** The project's compile settings, as the compile reads them from `Settings/compile.xml`. */
export interface CompileSettings {
  /** The items a compile takes. */
  scope: CompileScope;
  /** "Include text of containing group": a container's own text comes first. The Draft has none. */
  includeGroupText: boolean;
  /** "Treat compile group as complete manuscript", for a container or a collection. */
  treatAsComplete: boolean;
  /** "Include subdocuments": a selection takes the items inside the selected ones. */
  includeSelectionDescendants: boolean;
  /** The compile's contents filter, which leaves out items with a value. */
  filter?: CompileFilter;
  /** What the compile keeps of the text and converts to MultiMarkdown. */
  text: TextOptions;
  /** What each section starts with to lead back to its item: a link to Scrivener, or its ID. */
  backLinks?: 'link' | 'id';
  /** The project's title, for `<$projecttitle>`. */
  projectTitle: string;
  /** The project's short title, for `<$abbr_projecttitle>`. */
  abbreviatedTitle: string;
  /** The first author's name, for `<$author>`. */
  author: string;
  /** The author's forename, for `<$forename>`. */
  forename: string;
  /** The author's surname, for `<$surname>`. */
  surname: string;
  /** The MultiMarkdown metadata block, each value read once into text and placeholders. */
  metadata: MetadataEntry[];
  /** The ID of the format that `lastUsedFormat` gives, or empty when there is none. */
  lastUsedFormat: string;
  /** The project's own replacements, applied before the format's. */
  replacements: Replacement[];
  /** The project's Table of Contents settings, which `<$toc>` reads. */
  contents: ContentsSettings;
}

/**
 * The items a compile takes, by their Include in Compile, as the Compile menu of the Contents tab
 * offers them: the `Included` documents, the `Excluded` ones, or `All`.
 */
export const COMPILE_SCOPES = ['Included', 'Excluded', 'All'] as const;

/** The schema of the items a compile takes. Its values are `COMPILE_SCOPES`. */
export const compileScopeSchema = z.enum({
  /** The documents with Include in Compile on. */
  Included: 'Included',
  /** The documents with Include in Compile off. */
  Excluded: 'Excluded',
  /** Every document, whatever its Include in Compile. */
  All: 'All',
} satisfies Record<(typeof COMPILE_SCOPES)[number], (typeof COMPILE_SCOPES)[number]>);

/** The items a compile takes. See `COMPILE_SCOPES`. */
export type CompileScope = z.infer<typeof compileScopeSchema>;

/** Keeps only the items that match, rather than leaving them out. */
const keepSchema = z.boolean().optional();

/**
 * The schema of a contents filter on a label, a status, a collection, a custom metadata value (for
 * a list field, the option's ID) or the current selection. It leaves out what matches, or with `keep` only keeps what
 * does. It is strict, since a file or a JSON value gives it.
 */
export const compileFilterSchema = z.discriminatedUnion('field', [
  z.strictObject(
    {
      /** Keeps only the items that match, rather than leaving them out. */
      keep: keepSchema,
      /** What the filter matches on. */
      field: z.literal(['label', 'status', 'collection']),
      /** The ID of the label, status or collection. */
      value: z.string(),
    },
    { error: noKey('a filter') },
  ),
  z.strictObject(
    {
      /** Keeps only the items that match, rather than leaving them out. */
      keep: keepSchema,
      /** A custom metadata field. */
      field: z.literal('custom'),
      /** The field's ID. */
      fieldId: z.string(),
      /** The value to match, or for a list field the option's ID. */
      value: z.string(),
    },
    { error: noKey('a filter') },
  ),
  z.strictObject(
    {
      /** Keeps only the items that match, rather than leaving them out. */
      keep: keepSchema,
      /** The current selection, which the caller of the compile gives. */
      field: z.literal('selection'),
      /** The filter's type as the project's file names it. A write of the filter keeps the file's own. */
      type: z.string().optional(),
    },
    { error: noKey('a filter') },
  ),
]);

/**
 * A contents filter on a label, a status, a collection, a custom value or the current selection.
 * See `compileFilterSchema`.
 */
export type CompileFilter = z.infer<typeof compileFilterSchema>;

/** The project's choices for a compile format: the layout for each section type, by ID. */
export interface FormatAssignment {
  /** The layout's ID for each section type's ID. */
  layouts: Map<string, string>;
  /** The binder ID of the folder the format adds as front matter. */
  frontMatter?: string;
  /** The binder ID of the folder the format adds as back matter, after the Draft. */
  backMatter?: string;
}

/** The project's compile settings file. It stops when the project has never had a compile. */
export function compileFile(project: Project): CompileXml {
  if (!project.compileSettings) {
    throw new Error('No compile has run on the project, so it has no compile settings.');
  }
  return project.compileSettings;
}

/**
 * A section of the project's compile settings, which a template may leave out. A section left out
 * stops what needs it.
 *
 * @param section - The section, missing when the settings leave it out.
 * @param name - Its element's name, as the refusal names it.
 * @param doing - What needed it, as the refusal begins.
 * @returns The section.
 * @throws {@link UnsupportedError} When the settings leave it out.
 */
export function heldSection<T>(section: T | undefined, name: string, doing = ''): T {
  if (section) {
    return section;
  }
  throw new UnsupportedError(
    `${doing}compile settings with no ${name} element in ProjectSettings`,
    "Change the setting once in Scrivener's compile panel, which adds the element",
  );
}

/** The rows of the project's MultiMarkdown metadata, as its compile settings hold them. */
export const projectMetadata = (project: Project): MetadataValue[] =>
  compileFile(project).projectSettings.metadata?.mmd ?? [];

/** The project's compile settings, as the compile reads them. */
export function readSettings(project: Project): CompileSettings {
  const file = compileFile(project);
  stopOnUnknown('compile settings', project.unsupported.compileSettings);
  stopOnUnreadSettings('compile settings', compileXml.write(file), shapeOf(compileXml));
  const { options, replacements } = file.projectSettings;
  // When the settings leave the contents out, they compile as Scrivener's defaults: the Draft's
  // Included Documents, no filter until a person ticks Apply filter, and no group text. Scrivener
  // offers group text only for a container picked in the Draft.
  const content: Partial<Content> = file.projectSettings.content ?? {};
  // When the settings leave the metadata out, it is automatic, as empty fields are (23.4.2,
  // Metadata Tab). The title is the project's file name, and the short title is the title. The
  // author is the one that the compile gets from Author Information, and there is no MultiMarkdown
  // metadata block.
  const metadata = file.projectSettings.metadata;
  const rich = options.convertRichTextToMmd;
  const converting = rich?.convert === true;
  const settings: CompileSettings = {
    scope: known(
      COMPILE_SCOPES,
      content.scope ?? compileScopeSchema.enum.Included,
      'the scope of the compile',
    ),
    includeGroupText: content.includeGroupText === true,
    treatAsComplete: content.treatAsComplete === true,
    includeSelectionDescendants: content.includeSelectionDescendants === true,
    text: {
      // A conversion of rich text converts tables and lists too, and their own option is disabled.
      convertLists: converting || options.convertTablesAndListsToMmd === true,
      convertLinks: options.convertLinksToMmd === true && options.removeHyperlinks !== true,
      removeAnnotations: options.removeAnnotations === true,
      removeComments: options.removeComments === true,
      removeFootnotes: options.removeFootnotes === true,
      deleteStruckThrough: options.deleteStruckThroughText === true,
      ...(options.removeTrailingWhitespace === true ? { removeTrailingWhitespace: true } : {}),
      ...(converting
        ? {
            richText: {
              escape: rich.doNotEscape !== true,
              ...(options.treatPreservedAsRaw ? { preservedRaw: true } : {}),
            },
          }
        : {}),
    },
    projectTitle: metadata?.projectTitle ?? '',
    abbreviatedTitle: metadata?.abbreviatedTitle ?? '',
    author: metadata?.authors?.[0]?.name ?? '',
    forename: metadata?.forename ?? '',
    surname: metadata?.surname ?? '',
    metadata: (metadata?.mmd ?? []).map(readMetadataEntry),
    lastUsedFormat: lastUsedFormat(project)?.id ?? '',
    replacements,
    contents: readContents(options.ebook?.toc),
  };
  if (options.links?.insertBackLinks) {
    settings.backLinks = options.links.plainTextBackLinks ? 'id' : 'link';
  }
  const filter = content.filter && contentFilter(content.filter, project);
  if (filter) {
    settings.filter = filter;
  }
  return settings;
}

/** The setting of each kind of contents filter with a value to match, by its type in the file. */
const FILTER_SETTINGS: Readonly<Partial<Record<string, SettingId>>> = {
  Label: 'contents/filter-label',
  Status: 'contents/filter-status',
  Collection: 'contents/filter-collection',
  Custom: 'contents/filter-list',
};

/** The type in the file of a filter, and of a compile group, on the current selection. */
export const SELECTION_TYPE = 'Selection';

/**
 * Whether a filter's type in the file is the current selection: the one kind besides those with a
 * value.
 */
export const isSelectionType = (type: string): boolean => FILTER_SETTINGS[type] === undefined;

/** The contents filter. A filter with nothing to match stops the compile. */
function contentFilter(filter: ContentFilter, project: Project): CompileFilter | undefined {
  const { state, type, exclude, metadataFilterId: fieldId } = filter;
  if (state !== 'On') {
    return undefined;
  }
  const keep = exclude ? {} : { keep: true };
  if (isSelectionType(type)) {
    return { ...keep, field: 'selection', type };
  }
  const turnOff = 'or turn the filter off';
  if (type === 'Custom') {
    if (fieldId === undefined) {
      throw settingStop(
        'contents/filter-list',
        'compile contents filter on Custom',
        `Choose a custom field for the contents filter, ${turnOff}`,
      );
    }
    const field = project.customFields.find(({ id }) => id === fieldId);
    if (filter.metadataId === undefined && field?.type === 'Checkbox') {
      // The window shows Yes until a person chooses, and saves no value for it.
      return { ...keep, field: 'custom', fieldId, value: checkboxValue(true) };
    }
    if (filter.metadataId === undefined) {
      throw settingStop(
        'contents/filter-list',
        `a contents filter on the field "${field?.title ?? fieldId}" that the project saved with no value. No sample shows which value Scrivener takes`,
        `Choose the other value for the contents filter, then the one that you want, and save, ${turnOff}`,
      );
    }
    return { ...keep, field: 'custom', fieldId, value: filter.metadataId };
  }
  const value = { Label: filter.label, Status: filter.status, Collection: filter.collectionId }[
    type
  ];
  if (value === undefined) {
    throw settingStop(
      FILTER_SETTINGS[type]!,
      `compile contents filter on ${type}`,
      `Choose a ${type.toLowerCase()} for the contents filter, ${turnOff}`,
    );
  }
  if (type === 'Label') {
    return { ...keep, field: 'label', value };
  }
  return { ...keep, field: type === 'Status' ? 'status' : 'collection', value };
}

/** The value that a filter on a List field has for the items with no value in it. */
export const NO_LIST_VALUE = 'None';

/** The ID of the choices a format with none of its own takes. */
export const DEFAULT_CHOICES = 'DEFAULT';

/** A file type's own matter folder where it is locked to the type. Without the lock, Scrivener takes the default. */
const lockedIn = (own: FrontMatter | undefined) => (own?.lock ? own : undefined);

/** A format's front matter: the file type's own, when it is locked to it, or else the default. */
export const frontMatterOf = ({ frontAndBackMatter: matter }: FormatChoices, type: FileType) =>
  lockedIn(matter?.perFileType?.[type]?.front) ?? matter?.defaultFront;

/** A format's back matter, in the same way. */
export const backMatterOf = ({ frontAndBackMatter: matter }: FormatChoices, type: FileType) =>
  lockedIn(matter?.perFileType?.[type]?.back) ?? matter?.defaultBack;

/** Scrivener's own layout that prints an item as it is. */
export const AS_IS_LAYOUT = 'AS-IS';

/** The name of that layout, as a command takes and prints it. */
export const AS_IS_NAME = 'As-Is';

/**
 * The project's layout for each section type, and front and back matter folders, for a format and the
 * file type that it compiles to.
 */
export function readAssignment(
  project: Project,
  format: Pick<CompileFormat, 'id'>,
  type: FileType = MULTIMARKDOWN,
): FormatAssignment {
  // A format not yet set up for the project has nothing assigned, and compiles text only.
  const assigned = compileFile(project).formats.find((choices) => choices.id === format.id);
  if (!assigned) {
    return { layouts: new Map() };
  }
  const layouts = new Map(
    assigned.sectionLayouts.map(({ typeId, layoutId }) => [typeId, layoutId]),
  );
  const front = frontMatterOf(assigned, type);
  const back = backMatterOf(assigned, type);
  return {
    layouts,
    ...(front?.add ? { frontMatter: front.folderId } : {}),
    ...(back?.add ? { backMatter: back.folderId } : {}),
  };
}
