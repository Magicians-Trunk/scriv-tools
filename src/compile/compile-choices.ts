/**
 * The choices a person makes in Scrivener's compile panel for MultiMarkdown, read and changed as
 * one flat record. What they change lands in `project.compileSettings`. `saveProject` writes it
 * to `Settings/compile.xml`, where Scrivener reads the same choices.
 */
import {
  compileFile,
  compileFilterSchema,
  compileScopeSchema,
  heldSection,
  readSettings,
} from './compile-settings.ts';
import { noKey } from './schema-refusals.ts';
import { replacementRow, replacementSchema, replacementsFrom } from './replacements.ts';
import type { CompileFilter } from './compile-settings.ts';
import { writtenFilter } from './written-filter.ts';
import { z } from 'zod';
import type { Author, Content, MetadataValue, ProjectMetadata } from './compile-xml.ts';
import { compileXml, metadataValueSchema } from './compile-xml.ts';
import type { ProjectOptions } from './project-options.ts';
import { blankCompileSettings } from '../project/new-project.ts';
import type { Project } from '../project/project.ts';
import { newUnread } from '../xml/xml-codec.ts';
import { refuseForbidden } from '../xml/xml-characters.ts';

/**
 * The schema of what the compile panel chooses for the project, whichever format runs. It is
 * strict, since `project choices --set` reads it from a file.
 */
export const compileChoicesSchema = z.strictObject(
  {
    /** The items a compile takes. */
    scope: compileScopeSchema,
    /** "Include text of containing group": a container compile group's own text comes first. */
    includeGroupText: z.boolean(),
    /** "Treat compile group as complete manuscript", for a container or a collection. */
    treatAsComplete: z.boolean(),
    /** "Include subdocuments": a selection takes the items inside the selected ones. */
    includeSelectionDescendants: z.boolean(),
    /** Leaves items out, or keeps only those, by a value. */
    filter: compileFilterSchema.optional(),
    /** Leaves out linked comments. */
    removeComments: z.boolean(),
    /** Leaves out inline annotations. */
    removeAnnotations: z.boolean(),
    /** Leaves out footnotes, inline and linked. */
    removeFootnotes: z.boolean(),
    /** Leaves out struck-through text. */
    deleteStruckThrough: z.boolean(),
    /** Remove trailing whitespace: each document ends at its last word. */
    removeTrailingWhitespace: z.boolean(),
    /** Insert links back to Scrivener in each section. */
    insertBackLinks: z.boolean(),
    /** Insert unique document identifiers only, in place of those links. */
    plainBackLinks: z.boolean(),
    /** Writes links as their text alone. */
    removeHyperlinks: z.boolean(),
    /** Convert rich text to MultiMarkdown: bold and italic, and lists and tables with them. */
    convertRichText: z.boolean(),
    /** A conversion of rich text escapes Markdown's punctuation in the text. */
    escapeSpecialCharacters: z.boolean(),
    /** Treat "Preserve Formatting" as raw markup: the text is the writer's own Markdown. */
    preserveAsRaw: z.boolean(),
    /** Converts tables and lists to MultiMarkdown, when the compile does not convert rich text. */
    convertLists: z.boolean(),
    /** Converts links to MultiMarkdown links. */
    convertLinks: z.boolean(),
    /** The project's title, for `<$projecttitle>`. */
    projectTitle: z.string(),
    /** The project's short title, for `<$abbr_projecttitle>`. */
    abbreviatedTitle: z.string(),
    /** Each author's full name, with `;` between two. `<$author>` writes the first. */
    author: z.string(),
    /** The author's forename, for `<$forename>`. */
    forename: z.string(),
    /** The author's surname, for `<$surname>`. */
    surname: z.string(),
    /** The MultiMarkdown metadata block, which may hold placeholders. */
    metadata: z.array(metadataValueSchema),
    /** The project's own replacements, applied before the format's. */
    replacements: z.array(replacementSchema),
  },
  { error: noKey('the compile panel') },
);

/** What the compile panel chooses for the project. See `compileChoicesSchema`. */
export type CompileChoices = z.infer<typeof compileChoicesSchema>;

/** A change to the project's compile choices. What it does not give stays. */
export interface CompileChoicesChange extends Partial<CompileChoices> {
  /** The filter that the project holds, on or off. The filter stays on or off as it is. */
  heldFilter?: CompileFilter;
}

/** The project's compile choices. */
export function readCompileChoices(project: Project): CompileChoices {
  const settings = readSettings(project);
  const { options, metadata } = compileFile(project).projectSettings;
  return {
    scope: settings.scope,
    includeGroupText: settings.includeGroupText,
    treatAsComplete: settings.treatAsComplete,
    includeSelectionDescendants: settings.includeSelectionDescendants,
    ...(settings.filter ? { filter: settings.filter } : {}),
    removeComments: settings.text.removeComments,
    removeAnnotations: settings.text.removeAnnotations,
    removeFootnotes: settings.text.removeFootnotes,
    deleteStruckThrough: settings.text.deleteStruckThrough,
    removeTrailingWhitespace: options.removeTrailingWhitespace === true,
    insertBackLinks: options.links?.insertBackLinks === true,
    plainBackLinks: options.links?.plainTextBackLinks === true,
    removeHyperlinks: options.removeHyperlinks === true,
    convertRichText: options.convertRichTextToMmd?.convert === true,
    escapeSpecialCharacters: options.convertRichTextToMmd?.doNotEscape !== true,
    preserveAsRaw: options.treatPreservedAsRaw === true,
    convertLists: options.convertTablesAndListsToMmd === true,
    convertLinks: options.convertLinksToMmd === true,
    projectTitle: settings.projectTitle,
    abbreviatedTitle: settings.abbreviatedTitle,
    author: authorsText(metadata?.authors),
    forename: settings.forename,
    surname: settings.surname,
    metadata: (metadata?.mmd ?? []).map(({ key, value }) => ({ key, value })),
    replacements: settings.replacements.map(replacementRow),
  };
}

/**
 * What stands between two authors in the Authors field, to match L&L manual 23.4.2, Metadata Tab.
 */
const AUTHOR_SEPARATOR = ';';

/** Every author of a list, as the Authors field shows them. */
const authorsText = (authors: readonly Author[] = []): string =>
  authors.map(({ name }) => name).join(`${AUTHOR_SEPARATOR} `);

/**
 * The first author that the Authors field names, and the rest of the field. The name of a held
 * author can hold a semicolon, so the longest held name that the field starts with comes first.
 */
function firstAuthor(field: string, held: readonly Author[]): { name: string; rest: string } {
  const [name] = held
    .map((author) => author.name)
    .filter((each) => each !== '' && field.startsWith(each))
    .filter((each) => /^\s*(?:;|$)/.test(field.slice(each.length)))
    .toSorted((a, b) => b.length - a.length);
  const separator = field.indexOf(AUTHOR_SEPARATOR, name?.length);
  const end = separator === -1 ? field.length : separator;
  return { name: name ?? field.slice(0, end).trim(), rest: field.slice(end + 1).trimStart() };
}

/** Each name that the Authors field has, in order. */
function authorNames(field: string, held: readonly Author[]): string[] {
  const names: string[] = [];
  let left = field.trimStart();
  while (left !== '') {
    const { name, rest } = firstAuthor(left, held);
    names.push(name);
    left = rest;
  }
  return names.filter((name) => name !== '');
}

/**
 * The authors that the Authors field names, as the list of authors. An author that the list has
 * keeps what it says of them, for one name of the field. A new name takes over the author in its
 * place, where no name of the field is that author's.
 */
function setAuthors(metadata: ProjectMetadata, field: string): void {
  const held = metadata.authors ?? [];
  if (field === authorsText(held)) {
    return;
  }
  const names = authorNames(field, held);
  const left = new Set(held);
  const same = names.map((name) => {
    const author = [...left].find((each) => each.name === name);
    if (author) {
      left.delete(author);
    }
    return author;
  });
  metadata.authors = names.map((name, at) => {
    const place = held[at];
    const inPlace = place && left.has(place) ? place : undefined;
    return { ...(same[at] ?? inPlace), name };
  });
}

/**
 * Convert rich text to MultiMarkdown, and its Escape special characters, as changed. A project
 * that never set them writes nothing for them, until a change sets one.
 */
function setRichText(options: ProjectOptions, convert?: boolean, escape?: boolean) {
  const was = options.convertRichTextToMmd;
  if (convert === undefined && escape === undefined) {
    return;
  }
  const { doNotEscape, ...kept } = was ?? { convert: false };
  const escaping = escape ?? doNotEscape !== true;
  const now = { ...kept, convert: convert ?? kept.convert };
  if (!was && !now.convert && escaping) {
    return;
  }
  options.convertRichTextToMmd = escaping ? now : { ...now, doNotEscape: true };
}

/** The contents choices changed: what it does not give stays. */
function setContent(content: Content, changed: CompileChoicesChange) {
  if (changed.scope !== undefined) {
    content.scope = changed.scope;
  }
  if (changed.includeGroupText !== undefined) {
    content.includeGroupText = changed.includeGroupText;
  }
  if (changed.treatAsComplete !== undefined) {
    content.treatAsComplete = changed.treatAsComplete;
  }
  if (changed.includeSelectionDescendants !== undefined) {
    content.includeSelectionDescendants = changed.includeSelectionDescendants;
  }
  if ('filter' in changed) {
    content.filter = writtenFilter(content.filter, changed.filter);
  }
  if (changed.heldFilter !== undefined) {
    const { state } = content.filter;
    content.filter = { ...writtenFilter(content.filter, changed.heldFilter), state };
  }
}

/** The metadata choices changed: what it does not give stays. */
function setMetadata(metadata: ProjectMetadata, changed: Partial<CompileChoices>) {
  if (changed.projectTitle !== undefined) {
    metadata.projectTitle = changed.projectTitle;
  }
  if (changed.abbreviatedTitle !== undefined) {
    metadata.abbreviatedTitle = changed.abbreviatedTitle;
  }
  if (changed.author !== undefined) {
    setAuthors(metadata, changed.author);
  }
  if (changed.forename !== undefined) {
    metadata.forename = changed.forename;
  }
  if (changed.surname !== undefined) {
    metadata.surname = changed.surname;
  }
  if (changed.metadata) {
    metadata.mmd = changed.metadata;
  }
}

/** The contents tab's choices, besides its filter. */
const CONTENT_CHOICES = [
  'scope',
  'includeGroupText',
  'treatAsComplete',
  'includeSelectionDescendants',
] as const;
/** The metadata tab's choices, besides its metadata block. */
const METADATA_CHOICES = [
  'projectTitle',
  'abbreviatedTitle',
  'author',
  'forename',
  'surname',
] as const;

/** Whether a change sets any of the contents tab's choices. */
const changesContent = (changed: CompileChoicesChange) =>
  'filter' in changed ||
  changed.heldFilter !== undefined ||
  CONTENT_CHOICES.some((key) => changed[key] !== undefined);

/** Whether a change sets any of the metadata tab's choices. */
const changesMetadata = (changed: Partial<CompileChoices>) =>
  changed.metadata !== undefined || METADATA_CHOICES.some((key) => changed[key] !== undefined);

/**
 * A new project's contents settings, as Scrivener writes them: the Draft's Included Documents and
 * no filter.
 */
export const newProjectContent = async (): Promise<Content> =>
  compileXml.read(blankCompileSettings(), newUnread()).projectSettings.content!;

/**
 * Changes the project's compile choices. What the change does not give stays. Settings can leave out their
 * contents, as a template's may. A contents choice then starts the contents as a new project's.
 * Settings that leave out their metadata stop a change to it.
 */
export async function setCompileChoices(
  project: Project,
  changed: CompileChoicesChange,
): Promise<void> {
  refuseForbidden(changed, 'compile settings');
  const settings = compileFile(project).projectSettings;
  const { options } = settings;
  const blank =
    changesContent(changed) && !settings.content ? await newProjectContent() : undefined;
  // This finds the metadata before anything changes, so that a refusal changes nothing.
  const metadata =
    changesMetadata(changed) && heldSection(settings.metadata, 'MetaData', 'a change to ');
  if (changesContent(changed)) {
    setContent((settings.content ??= blank!), changed);
  }
  if (metadata) {
    setMetadata(metadata, changed);
  }
  if (changed.removeComments !== undefined) {
    options.removeComments = changed.removeComments;
  }
  if (changed.removeAnnotations !== undefined) {
    options.removeAnnotations = changed.removeAnnotations;
  }
  if (changed.removeFootnotes !== undefined) {
    options.removeFootnotes = changed.removeFootnotes;
  }
  if (changed.deleteStruckThrough !== undefined) {
    options.deleteStruckThroughText = changed.deleteStruckThrough;
  }
  if (changed.removeTrailingWhitespace !== undefined) {
    options.removeTrailingWhitespace = changed.removeTrailingWhitespace;
  }
  if (changed.insertBackLinks !== undefined) {
    (options.links ??= {}).insertBackLinks = changed.insertBackLinks;
  }
  if (changed.plainBackLinks !== undefined) {
    (options.links ??= {}).plainTextBackLinks = changed.plainBackLinks;
  }
  if (changed.removeHyperlinks !== undefined) {
    options.removeHyperlinks = changed.removeHyperlinks;
  }
  if (changed.preserveAsRaw !== undefined) {
    options.treatPreservedAsRaw = changed.preserveAsRaw;
  }
  setRichText(options, changed.convertRichText, changed.escapeSpecialCharacters);
  if (changed.convertLists !== undefined) {
    options.convertTablesAndListsToMmd = changed.convertLists;
  }
  if (changed.convertLinks !== undefined) {
    options.convertLinksToMmd = changed.convertLinks;
  }
  if (changed.replacements) {
    settings.replacements = replacementsFrom(changed.replacements, settings.replacements);
  }
}

/**
 * Metadata with a key set, or without the key when the change gives it no value. A new key goes
 * last, as the compile panel's Metadata tab adds a row.
 */
export function metadataWithKey(
  metadata: MetadataValue[],
  key: string,
  value: string | undefined,
): MetadataValue[] {
  const held = metadata.findIndex((entry) => entry.key === key);
  const now = value === undefined ? [] : [{ key, value }];
  return held < 0 ? [...metadata, ...now] : metadata.toSpliced(held, 1, ...now);
}
