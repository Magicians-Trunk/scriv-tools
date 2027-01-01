/**
 * A comparison of two versions of a project, as data: its binder, every document's text and
 * notes, and all that changes what it compiles to. What only records a save or a window never
 * shows: stamps, the checksums, the search index, and selections.
 */
import { binderPlaces, compareBinders } from '../binder/binder-compare.ts';
import type { BinderChange, ProjectVersion } from '../binder/binder-compare.ts';
import { FORMAT_EXTENSION, listFormats, PROJECT_FORMATS } from '../compile/compile-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { compareDocument } from './document-compare.ts';
import type { DocumentComparison } from './document-compare.ts';
import { documentFaces } from './paragraph-faces.ts';
import { DOCUMENT_FILES, readDocumentText } from '../document/document.ts';
import type { DocumentPart } from '../document/document.ts';
import type { Styles } from '../edit/edit-pieces.ts';
import { isProjectFile } from '../project/project-names.ts';
import type { Project } from '../project/project.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { same } from '../rtf/rich-text.ts';
import { chosenTargets } from '../project/project-targets.ts';
import { takesScrivenerColour } from '../project/scrivx.ts';
import type { Collection, Scrivx } from '../project/scrivx.ts';
import { valueChanges } from './value-compare.ts';
import type { ValueChange } from './value-compare.ts';

/** The parts of a compile format's path: `Settings/Compile Formats/<name>.scrformat`. */
const FORMAT_PATH_PARTS = 3;

/** The parts of the path of an item's file: `Files/Data/<id>/<name>`. */
const ITEM_FILE_PATH_PARTS = 4;

/** What the `.scrivx` file holds besides the binder that a reader of the project can see. */
export const PROJECT_SETTINGS = [
  'collections',
  'keywords',
  'sectionTypes',
  'labelSettings',
  'statusSettings',
  'customFields',
  'projectBookmarks',
  'templateFolderId',
  'bookmarksFolderId',
  'autoComplete',
  'targets',
  'printSettings',
  'externalSyncMap',
] as const satisfies readonly (keyof Scrivx)[];

/** A collection as the project holds it: without the colour Scrivener gives it, if it gives one. */
export const ownCollection = (collection: Collection) =>
  takesScrivenerColour(collection) ? { ...collection, color: [] } : collection;

/**
 * The project's settings as a value, each collection as the project holds it, and the targets as a
 * person chose them.
 */
export function projectSettings(project: Scrivx): Record<string, unknown> {
  return {
    ...Object.fromEntries(PROJECT_SETTINGS.map((key) => [key, project[key]])),
    collections: project.collections.map(ownCollection),
    targets: chosenTargets(project.targets),
  };
}

/** A style as a reader sees it, whatever its sample's RTF says otherwise. */
export function styleFace(project: Styles, { format, ...style }: ProjectStyle) {
  return { ...style, sample: documentFaces(project, format).map(({ whole }) => whole) };
}

/** What became of a style: its name, and what changed in it. */
export interface StyleChange {
  /** The style's ID. */
  id: string;
  /** Its name: the new one, or the old one for a style removed. */
  name: string;
  /** Whether it came, went or changed. */
  kind: 'added' | 'removed' | 'changed';
  /** Each value of it that changed. None for a style added or removed. */
  changes: ValueChange[];
}

/**
 * The compile formats of two versions, the old version's first, each read once. A caller that
 * compares the projects and their settings reads them once, and gives them to both.
 */
export type ComparedFormats = [was: FoundFormat[], now: FoundFormat[]];

/** Reads the compile formats of two versions of a project. */
export const readComparedFormats = async (was: Project, now: Project): Promise<ComparedFormats> => [
  await listFormats(was),
  await listFormats(now),
];

/** What became of a compile format of the project's own. */
export interface FormatChange {
  /** The format's name, which is what tells one format from another. */
  name: string;
  /** Whether it came, went or changed. */
  kind: 'added' | 'removed' | 'changed';
  /** Each value of it that changed. None for a format added or removed. */
  changes: ValueChange[];
}

/** One document of an item that changed, with where the item is. */
export interface DocumentChange extends DocumentComparison {
  /** The item's ID. */
  item: string;
  /** The item's title, as the binder shows it. */
  title: string;
  /** The titles that lead to the item, its own last: in the new binder, or the old for an item removed. */
  path: string[];
  /** Which of the item's documents changed: its text or its notes. */
  part: DocumentPart;
}

/** An item's synopsis that changed, with where the item is. */
export interface SynopsisChange {
  /** The item's ID. */
  item: string;
  /** The item's title, as the binder shows it. */
  title: string;
  /** The titles that lead to the item, its own last: in the new binder, or the old for an item removed. */
  path: string[];
  /** The old synopsis. Empty when there was none. */
  was: string;
  /** The new synopsis. Empty when there is none, or the item has gone. */
  now: string;
}

/** Two versions of a project compared, part by part. An empty list means that part is the same. */
export interface ProjectComparison {
  /** What became of the binder's items. */
  items: BinderChange[];
  /**
   * Each document that changed: by item in the new binder's order, then the removed items in the
   * old one's, with an item's text before its notes.
   */
  documents: DocumentChange[];
  /** Each synopsis that changed, by item in the same order as `documents`. */
  synopses: SynopsisChange[];
  /** Each style that changed, in the new version's order, then those removed. */
  styles: StyleChange[];
  /** Each compile setting that changed. */
  compile: ValueChange[];
  /** Each of the project's own compile formats that changed, in the new version's order, then those removed. */
  formats: FormatChange[];
  /** Each project setting that changed. */
  settings: ValueChange[];
}

/** The styles of two versions as one list: a renamed style goes by its new name in both. */
export function sharedStyles(was: Project, now: Project): Styles {
  const held = new Set(now.styles.map(({ id }) => id));
  const gone = was.styles.filter(({ id }) => !held.has(id));
  return { styles: [...now.styles, ...gone], files: now.files };
}

function compareStyles(was: Project, now: Project, shared: Styles): StyleChange[] {
  const before = new Map(was.styles.map((style) => [style.id, style]));
  const changes: StyleChange[] = [];
  for (const style of now.styles) {
    const { id, name } = style;
    const old = before.get(id);
    if (!old) {
      changes.push({ id, name, kind: 'added', changes: [] });
    } else {
      const held = valueChanges(styleFace(shared, old), styleFace(shared, style));
      if (held.length > 0) {
        changes.push({ id, name, kind: 'changed', changes: held });
      }
    }
    before.delete(id);
  }
  for (const { id, name } of before.values()) {
    changes.push({ id, name, kind: 'removed', changes: [] });
  }
  return changes;
}

function compareFormats(was: FoundFormat[], now: FoundFormat[]): FormatChange[] {
  const before = new Map(was.map((format) => [format.name, format]));
  const changes: FormatChange[] = [];
  for (const { name, model } of now) {
    const old = before.get(name);
    before.delete(name);
    if (!old) {
      changes.push({ name, kind: 'added', changes: [] });
    } else if (!same(old.model, model)) {
      changes.push({ name, kind: 'changed', changes: valueChanges(old.model, model) });
    }
  }
  for (const { name } of before.values()) {
    changes.push({ name, kind: 'removed', changes: [] });
  }
  return changes;
}

/** The files that hold an item's text, notes and synopsis, in its folder. */
const ITEM_FILES = new Set([
  ...(['content', 'notes'] as const).flatMap((part) =>
    DOCUMENT_FILES.map((extension) => `${part}.${extension}`),
  ),
  'synopsis.txt',
]);

/** A file a comparison reads: one of the project's own, or one of an item's, by the item's ID. */
export interface ComparedFile {
  /**
   * The item whose text, notes or synopsis the file holds. None for a file of the project's own.
   */
  item?: string;
}

/**
 * Whether a comparison of two versions of a project reads a file, and for which item. A
 * comparison reads the `.scrivx` file, the styles, the compile settings and the project's own
 * formats, and each compared item's text, notes and synopsis: never research files, the search
 * index, QuickLook previews or snapshots.
 *
 * @param file - The file's path inside the project's folder, its parts joined by `/`.
 * @returns What the file is to a comparison, or `undefined` for a file none reads.
 *
 * @example
 * ```ts
 * comparedFile('Files/Data/5A0C/content.rtf'); // { item: '5A0C' }
 * comparedFile('Files/Data/5A0C/content.pdf'); // undefined
 * ```
 */
export function comparedFile(file: string): ComparedFile | undefined {
  const parts = file.split('/');
  const [folder, inside, item, name] = parts;
  if (parts.length === 1 && isProjectFile(file)) {
    return {};
  }
  if (file === 'Files/styles.xml' || file === 'Settings/compile.xml') {
    return {};
  }
  const [settings, formats] = PROJECT_FORMATS;
  if (parts.length === FORMAT_PATH_PARTS && folder === settings && inside === formats) {
    return item!.endsWith(FORMAT_EXTENSION) ? {} : undefined;
  }
  const held = parts.length === ITEM_FILE_PATH_PARTS && folder === 'Files' && inside === 'Data';
  return held && ITEM_FILES.has(name!) ? { item: item! } : undefined;
}

/**
 * Compares two versions of a project. Nothing here prints, and nothing changes either. It waits for
 * each file as it comes to it.
 *
 * @param was - The old version.
 * @param now - The new version.
 * @param only - The IDs of the items whose text, notes and synopses to compare. Every item's by
 *   default. The comparison takes the binder, the styles and the settings whole either way.
 * @param formats - The compile formats of both versions, as the caller read them. It reads them
 *   when the caller gives none.
 * @returns What changed, part by part. `comparisonLines` gives it as lines for a person to read.
 *
 * @example
 * ```ts
 * const compared = await compareProjects(before, after);
 * console.log(comparisonLines(compared).join('\n'));
 * ```
 */
export async function compareProjects(
  was: ProjectVersion,
  now: ProjectVersion,
  only?: ReadonlySet<string>,
  formats?: ComparedFormats,
): Promise<ProjectComparison> {
  const read = formats ?? (await readComparedFormats(was.project, now.project));
  const shared = sharedStyles(was.project, now.project);
  const items = await compareBinders(was, now);
  const documents: DocumentChange[] = [];
  const synopses: SynopsisChange[] = [];
  const kept = await binderPlaces(now);
  const gone = [...(await binderPlaces(was))].filter(([id]) => !kept.has(id));
  for (const [id, { path }] of [...kept, ...gone]) {
    if (only && !only.has(id)) {
      continue;
    }
    const title = path.at(-1)!;
    for (const part of ['content', 'notes'] as const) {
      const before = await was.documents.promises.text(id, part);
      const after = kept.has(id)
        ? await now.documents.promises.text(id, part)
        : readDocumentText('');
      const compared = compareDocument(shared, before, after);
      if (compared.changed) {
        documents.push({ ...compared, item: id, title, path, part });
      }
    }
    const before = await was.documents.promises.synopsis(id);
    const after = kept.has(id) ? await now.documents.promises.synopsis(id) : '';
    if (before !== after) {
      synopses.push({ item: id, title, path, was: before, now: after });
    }
  }
  return {
    items,
    documents,
    synopses,
    styles: compareStyles(was.project, now.project, shared),
    compile: valueChanges(was.project.compileSettings, now.project.compileSettings),
    formats: compareFormats(...read),
    settings: valueChanges(projectSettings(was.project), projectSettings(now.project)),
  };
}
