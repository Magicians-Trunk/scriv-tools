import type { FileCalls } from '@magicians/filesystem/file-calls';
import { isProjectFile } from './project-names.ts';
import { noProjectError, ProjectNotFoundError } from './project-path.ts';
import { isThere } from './file-reads.ts';
import type { MemoryFiles } from './memory-files.ts';
import * as path from 'pathe';
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentReads, DocumentText } from '../document/document.ts';
import { markupText } from '../rtf/markup.ts';
import { scrivxFile } from './scrivx.ts';
import type { Scrivx } from './scrivx.ts';
import { newUnread } from '../xml/xml-codec.ts';
import type { Unread } from '../xml/xml-codec.ts';
import { compileXml } from '../compile/compile-xml.ts';
import type { CompileXml } from '../compile/compile-xml.ts';
import { readStyles } from './project-styles.ts';
import type { TakesNew } from './project-ids.ts';
import type { ProjectStyle } from './project-styles.ts';
import { children, readXmlAsync } from '../xml/xml.ts';

/**
 * An open Scrivener project: its folder, everything its `.scrivx` file holds, and its style
 * names. The library reads its documents apart from it (`projectDocuments`).
 */
export interface Project extends Scrivx, TakesNew {
  /** The project's `.scriv` folder: the folder its `.scrivx` file is in. */
  dir: string;
  /** Where the project's files are: in memory, for a project that `openProject` read. */
  files: MemoryFiles;
  /**
   * The file system that `openProject` read the project from, where a save writes it back. None
   * for a project opened in memory, whose save writes only to its files.
   */
  fileSystem?: FileCalls;
  /** The `.scrivx` file's path. */
  file: string;
  /** The project's styles, from `Files/styles.xml`. */
  styles: ProjectStyle[];
  /** The project's compile settings, from `Settings/compile.xml`; none before its first compile. */
  compileSettings?: CompileXml;
  /**
   * What each of the project's files holds that the library does not know, so cannot write back:
   * an attribute, an element or a value. The library reads the project without it, and does not write a file
   * while it holds any.
   */
  unsupported: ProjectUnsupported;
}

/** What each of the project's files holds that the library does not know. */
export interface ProjectUnsupported {
  /** What its `.scrivx` file holds. */
  scrivx: Unread;
  /** What its `Files/styles.xml` holds. */
  styles: Unread;
  /** What its `Settings/compile.xml` holds. */
  compileSettings: Unread;
}

/**
 * Opens a project already in memory from its `.scrivx` file or its `.scriv` folder: its
 * `.scrivx`, its styles and its compile settings.
 * What a file holds that the library does not know goes in `unsupported`, as do bytes that are not
 * UTF-8, which a save would not write back as they were. The open reads no other file. Each of the
 * three that the files hold by its path alone, it reads from where the files came from.
 *
 * @param input - The `.scrivx` file or the `.scriv` folder, resolved from the working folder.
 * @param files - Where the library reads the files from, such as files in memory.
 * @returns A promise of the project. The library reads its documents apart from it, with `projectDocuments`.
 * @throws {@link ProjectNotFoundError} When the path is not there.
 * @throws Error When the `.scriv` folder does not hold exactly one `.scrivx` file, one of the files is not well-formed
 *   XML or has no root element of the kind it should, or the `.scrivx` has no binder.
 * @throws Error What stopped a read of one of the files, as the files give it.
 *
 * @example
 * ```ts
 * const project = await openInMemory('/Notes.scriv', memoryFiles(entries));
 * const documents = projectDocuments(project.dir, project.files);
 * ```
 */
export async function openInMemory(input: string, files: MemoryFiles): Promise<Project> {
  const reads = files.promises;
  const resolved = path.resolve(input);
  if (!(await isThere(reads, resolved))) {
    throw new ProjectNotFoundError(`Project not found: ${resolved}`);
  }
  let file = resolved;
  if ((await reads.stat(resolved)).isDirectory()) {
    const found = (await reads.readdir(resolved)).filter(isProjectFile);
    if (found.length === 0) {
      throw await noProjectError(resolved, reads);
    }
    if (found.length > 1) {
      throw new Error(`Expected one .scrivx file in ${resolved}`);
    }
    file = path.join(resolved, found[0]!);
  }
  const dir = path.dirname(file);
  const found: ProjectUnsupported = {
    scrivx: newUnread(),
    styles: newUnread(),
    compileSettings: newUnread(),
  };
  const root = await readXmlAsync(file, 'ScrivenerProject', reads, { unread: found.scrivx });
  if (children(root, 'Binder').length === 0) {
    throw new Error(`${file} has no binder.`);
  }
  const scrivx = scrivxFile.read(root, found.scrivx);
  const compilePath = path.join(dir, 'Settings', 'compile.xml');
  const project: Project = {
    ...scrivx,
    dir,
    files,
    file,
    styles: await readStyles(dir, reads, found.styles),
    unsupported: found,
  };
  if (await isThere(reads, compilePath)) {
    project.compileSettings = compileXml.read(
      await readXmlAsync(compilePath, compileXml.name, reads, {
        order: compileXml.ordered,
        unread: found.compileSettings,
      }),
      found.compileSettings,
    );
  }
  return project;
}

/**
 * The name of the project's style with the ID; empty when the project has no such style.
 *
 * @param project - The project, or anything with its styles.
 * @param id - The style's ID; `undefined` for none.
 * @returns The style's name, or `''`.
 */
export function styleName(
  { styles }: { styles: Pick<ProjectStyle, 'id' | 'name'>[] },
  id: string | undefined,
): string {
  return styles.find((style) => style.id === id)?.name ?? '';
}

/**
 * Every item under `items`, in binder order, each before its children.
 *
 * @param items - The items at the top.
 * @returns Them and everything under them, depth first.
 */
export function flatten<
  T extends {
    /** The items under it, in binder order. */
    children: T[];
  },
>(items: T[]): T[] {
  return items.flatMap((item) => [item, ...flatten(item.children)]);
}

/** A binder, for lookups that do not walk it each time. It goes stale once the binder changes. */
export interface BinderIndex {
  /** Each item, by its ID. */
  byId: Map<string, BinderItem>;
  /** Each item's parent, by the item. An item at the top has none. */
  parents: Map<BinderItem, BinderItem>;
  /** The first item in binder order with each title. */
  byTitle: Map<string, BinderItem>;
}

/**
 * A binder indexed, to look items up by ID, by title, and by their parent.
 *
 * @param binder - The binder's items at the top.
 * @returns The index, which goes stale once the binder changes.
 */
export function indexBinder(binder: BinderItem[]): BinderIndex {
  const index: BinderIndex = { byId: new Map(), parents: new Map(), byTitle: new Map() };
  for (const item of flatten(binder)) {
    index.byId.set(item.id, item);
    const title = binderTitle(item);
    if (title !== undefined && !index.byTitle.has(title)) {
      index.byTitle.set(title, item);
    }
    for (const descendant of item.children) {
      index.parents.set(descendant, item);
    }
  }
  return index;
}

/**
 * The item with the binder ID; stops when there is none.
 *
 * @param index - The binder's index.
 * @param id - The item's ID.
 * @returns The item.
 * @throws Error When no item has the ID.
 */
export function findItem(index: Pick<BinderIndex, 'byId'>, id: string): BinderItem {
  const item = index.byId.get(id);
  if (!item) {
    throw new Error(`No binder item with id ${id}`);
  }
  return item;
}

/**
 * The item's ancestors, from the top of the binder down to its parent.
 *
 * @param index - The binder's index.
 * @param item - The item.
 * @returns Its ancestors. None for an item at the top.
 */
export function ancestorsOf(index: BinderIndex, item: BinderItem): BinderItem[] {
  const chain: BinderItem[] = [];
  for (let parent = index.parents.get(item); parent; parent = index.parents.get(parent)) {
    chain.unshift(parent);
  }
  return chain;
}

/**
 * What a project is called: its folder's name.
 *
 * @param project - The project, or anything with its folder.
 * @returns The folder's name without `.scriv`.
 */
export const projectName = ({ dir }: Pick<Project, 'dir'>) => path.basename(dir, '.scriv');

/**
 * The project's Draft folder, which every compile starts from.
 *
 * @param project - The project, or anything with its binder.
 * @returns The first item at the top of the binder that is a Draft folder.
 * @throws Error When the project has no Draft folder.
 */
export function draftFolder(project: Pick<Project, 'binder'>): BinderItem {
  const draft = project.binder.find((item) => item.type === 'DraftFolder');
  if (!draft) {
    throw new Error('The project has no Draft folder.');
  }
  return draft;
}

/**
 * An item's own title in the binder. A title that is empty, or of spaces alone, is no title.
 *
 * @param item - The item.
 * @returns The title as the binder holds it, or nothing for an untitled item.
 */
export const binderTitle = ({ title }: Pick<BinderItem, 'title'>): string | undefined =>
  title?.trim() === '' ? undefined : title;

/**
 * The title Scrivener shows for an item: its binder title, else the first line of its synopsis,
 * else the first line of its text, else "Untitled Document" or "Untitled Folder". It reads no
 * document of an item that has a binder title.
 *
 * @param item - The item.
 * @param documents - The project's documents, as promises.
 * @returns The title.
 * @throws Error When the read of a document fails, which names its file.
 */
export async function adaptiveTitleAsync(
  item: BinderItem,
  documents: DocumentReads,
): Promise<string> {
  const title = binderTitle(item);
  if (title !== undefined) {
    return title;
  }
  return derivedTitle(
    item.type,
    await documents.synopsis(item.id),
    paragraphTexts(await documents.text(item.id)),
  );
}

/** What each paragraph of a document says. */
const paragraphTexts = ({ paragraphs }: DocumentText): string[] =>
  paragraphs.map(({ content }) => markupText(content));

/**
 * The title an item takes from a synopsis and its text's lines, with no binder title.
 *
 * @param type - The item's type; `Folder` takes a folder's title, anything else as a document.
 * @param synopsis - Its synopsis.
 * @param lines - Its text's lines.
 * @returns The synopsis's first line with text, else the text's, its spaces trimmed. Else
 *   "Untitled Folder" or "Untitled Document".
 */
export function derivedTitle(type: string, synopsis: string, lines: readonly string[]) {
  const untitled = type === 'Folder' ? 'Untitled Folder' : 'Untitled Document';
  return firstLine(synopsis.split('\n')) ?? firstLine(lines) ?? untitled;
}

/** The first line with text in it, without the spaces around it, as Scrivener titles an item. */
function firstLine(lines: readonly string[]): string | undefined {
  return lines.map((line) => line.trim()).find((line) => line !== '');
}

/**
 * The item's section type: the one chosen by hand, else the one it takes from the structure (see
 * `structureTypeId`).
 */
export function sectionTypeId(
  project: Project,
  item: BinderItem,
  level: number,
  inherited?: string,
): string | undefined {
  return item.metadata?.sectionType?.id || structureTypeId(project, item, level, inherited);
}

/**
 * The section type an item takes from the structure, whatever it has by hand: the one the nearest
 * group above gives its subdocuments, else the project's default for its kind (folder, text with
 * children, text) at its level. The last level listed covers every deeper one.
 *
 * @param project - The project, for its levels.
 * @param item - The item.
 * @param level - How deep in the binder it is, from 0 at the top.
 * @param inherited - The section type the nearest group above gives its subdocuments, if one does.
 * @returns The section type's ID, or `undefined` where the project gives none.
 */
export function structureTypeId(
  project: Project,
  item: BinderItem,
  level: number,
  inherited?: string,
): string | undefined {
  if (inherited !== undefined) {
    return inherited;
  }
  const types = project.sectionTypes.levels[levelKind(item)];
  return types[Math.min(level, types.length - 1)];
}

/**
 * Which of the project's level rows an item's section type comes from: a folder's, a file group's
 * (a text with subdocuments), or a plain text's. A folder or a file group can give its subdocuments
 * a section type.
 *
 * @param item - The item.
 * @returns `folders`, `containers` or `files`, as the project's Section Types name the rows.
 */
export function levelKind(item: BinderItem): keyof Project['sectionTypes']['levels'] {
  if (item.type.endsWith('Folder')) {
    return 'folders';
  }
  return item.children.length > 0 ? 'containers' : 'files';
}

/** Scrivener's "No Label" and "No Status" entries' ID. */
export const NONE_ID = '-1';

/** What the compile calls the label of an item that has none. */
export const NO_LABEL = 'No Label';

/** What the compile calls the status of an item that has none. */
export const NO_STATUS = 'No Status';

/**
 * The name of the item's label. None when it has none, or one the project does not list.
 *
 * @param project - The project, which lists its labels.
 * @param item - The item.
 * @returns The label's name, or `undefined`.
 */
export function labelName(
  project: Pick<Scrivx, 'labelSettings'>,
  item: BinderItem,
): string | undefined {
  const id = item.metadata?.labelId;
  if (id === NONE_ID) {
    return undefined;
  }
  return project.labelSettings.labels.find((label) => label.id === id)?.name;
}

/**
 * The name of the item's status. None when it has none, or one the project does not list.
 *
 * @param project - The project, which lists its statuses.
 * @param item - The item.
 * @returns The status's name, or `undefined`.
 */
export function statusName(
  project: Pick<Scrivx, 'statusSettings'>,
  item: BinderItem,
): string | undefined {
  const id = item.metadata?.statusId;
  if (id === NONE_ID) {
    return undefined;
  }
  return project.statusSettings.statuses.find((status) => status.id === id)?.name;
}

/**
 * The name of the section type with the ID, if the project lists it.
 *
 * @param project - The project, which lists its section types.
 * @param id - The section type's ID; `undefined` for none.
 * @returns The section type's name, or `undefined`.
 */
export function sectionTypeName(project: Project, id: string | undefined): string | undefined {
  return project.sectionTypes.definitions.find((type) => type.id === id)?.name;
}
