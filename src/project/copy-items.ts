/**
 * Items copied out of one project for another to take in, as Scrivener copies items dragged from
 * one project's binder to another's: each with the items under it, every file of theirs, and the
 * names behind the IDs their metadata holds. The other project matches those by name. Nothing here
 * names a path on the computer: a file goes by its place inside a project.
 */
import * as path from 'pathe';
import { BINDER_FOLDERS } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { EditError } from '../edit/edit-pieces.ts';
import { isThere } from './file-reads.ts';
import { filesUnderAsync } from './files.ts';
import { itemFolder, snapshotsFolder } from './item-folders.ts';
import { findItem, flatten, indexBinder, projectName } from './project.ts';
import type { Project } from './project.ts';
import type { ProjectStyle } from './project-styles.ts';
import { lastUsedSettings, sectionSettings } from './section-settings.ts';
import type { SectionSettings } from './section-settings.ts';
import type { CustomField, Keyword, Label, SectionTypeDefinition, Status } from './scrivx.ts';

/** What the IDs in the copied items' metadata and text name in the project they came from. */
export interface CopiedNames {
  /** Its labels. */
  labels: Label[];
  /** Its statuses. */
  statuses: Status[];
  /** Its keywords, each without those filed under it. */
  keywords: Omit<Keyword, 'children'>[];
  /** Its custom metadata fields. */
  fields: CustomField[];
  /** Its section types. */
  sectionTypes: SectionTypeDefinition[];
  /** Its styles, each with its definition, for a project that lacks one to add it. */
  styles: ProjectStyle[];
}

/** Items copied out of a project, for another project to take in with `pasteItems`. */
export interface CopiedItems {
  /** The name of the project they came from. */
  from: string;
  /** The items, in binder order, each with those under it, as the project holds them. */
  items: BinderItem[];
  /**
   * Every file of theirs, by its path inside the project: those in their folders,
   * `Files/Data/<ID>/`, and their snapshots, `Snapshots/<ID>.snapshots/`.
   */
  files: [string, Uint8Array][];
  /** What their metadata's IDs name. */
  names: CopiedNames;
  /**
   * The project's settings that reach every section of its compile, which the copies can't carry.
   * None for a project never compiled, or whose last used format it does not hold.
   */
  settings?: SectionSettings;
}

/** The files under a folder of the project, by their paths inside it. */
async function filesIn({ dir, files }: Project, folder: string): Promise<[string, Uint8Array][]> {
  const reads = files.promises;
  if (!(await isThere(reads, folder)) || !(await reads.stat(folder)).isDirectory()) {
    return [];
  }
  const inside = path.relative(dir, folder);
  const found = await filesUnderAsync(reads, folder);
  return found.map(([file, bytes]) => [path.join(inside, file), bytes]);
}

/** The names behind the IDs the project's items hold. */
function namesOf(project: Project): CopiedNames {
  return {
    labels: project.labelSettings.labels,
    statuses: project.statusSettings.statuses,
    keywords: flatten(project.keywords ?? []).map(({ children: _under, ...keyword }) => keyword),
    fields: project.customFields,
    sectionTypes: project.sectionTypes.definitions,
    styles: project.styles,
  };
}

/**
 * Copies items out of a project, to drop in another: each with the items under it, every file in
 * their folders and their snapshots, the names of the project's labels, statuses, keywords,
 * custom fields and section types, its styles, and its settings that reach every section of its
 * compile. An item under another copied item goes with
 * that one, once. The project does not change. It reads the files of those items alone, one after
 * another.
 *
 * @param project - The project the items are in.
 * @param ids - The items' binder IDs.
 * @param format - The compile format whose settings go with the copy, or the last one used when the
 *   caller gives none.
 * @returns The copy, which holds nothing of the project's but what it says.
 * @throws {@link EditError} When an item is not in the binder, or is one of the binder's own
 *   folders: the Draft, the Research folder or the Trash.
 * @throws Error What stopped a read of one of the files.
 */
export async function copyItems(
  project: Project,
  ids: readonly string[],
  format?: FoundFormat,
): Promise<CopiedItems> {
  const index = indexBinder(project.binder);
  const chosen = new Set<BinderItem>();
  for (const id of ids) {
    if (!index.byId.has(id)) {
      throw new EditError(`No item in the binder has the ID ${id}.`);
    }
    const item = findItem(index, id);
    if (BINDER_FOLDERS.has(item.type)) {
      throw new EditError(
        `"${item.title}" is one of the binder's own folders, so it isn't copied.`,
      );
    }
    chosen.add(item);
  }
  const under = new Set([...chosen].flatMap(({ children }) => flatten(children)));
  const items = flatten(project.binder).filter((item) => chosen.has(item) && !under.has(item));
  const files: CopiedItems['files'] = [];
  for (const { id } of flatten(items)) {
    files.push(...(await filesIn(project, itemFolder(project.dir, id))));
    files.push(...(await filesIn(project, snapshotsFolder(project.dir, id))));
  }
  const copied = {
    from: projectName(project),
    items: structuredClone(items),
    files,
    names: namesOf(project),
  };
  const settings = format ? sectionSettings(project, format) : await lastUsedSettings(project);
  return { ...copied, ...(settings ? { settings } : {}) };
}

/** An item's own files and snapshots, by their paths inside a project. */
const ITEM_FILE = /^(?:Files\/Data\/([0-9A-Z-]+)|Snapshots\/([0-9A-Z-]+)\.snapshots)\/(.+)$/iu;

/** A copied file of an item's own: the item's ID, and its path under another item's ID. */
export interface CopiedFile {
  /** The ID of the item it is of. */
  id: string;
  /**
   * Its path inside a project, in the folder of the item with another ID.
   *
   * @param id - The other item's ID.
   * @returns The path.
   */
  under: (id: string) => string;
}

/**
 * The item a copied file is of, by its path inside the project: nothing for a path that is not in
 * an item's folder or snapshots, or that climbs out of them.
 *
 * @param file - The file's path inside the project that the copy came from.
 * @returns The item's ID, and the file's path under another's.
 */
export function copiedFileOf(file: string): CopiedFile | undefined {
  const [, folder, snapshots, inside] = ITEM_FILE.exec(file) ?? [];
  const parts = inside?.split('/') ?? [];
  if (parts.some((part) => part === '.' || part === '..' || part === '' || part.includes('\\'))) {
    return undefined;
  }
  if (folder !== undefined) {
    return { id: folder, under: (id) => `Files/Data/${id}/${inside}` };
  }
  if (snapshots === undefined) {
    return undefined;
  }
  return { id: snapshots, under: (id) => `Snapshots/${id}.snapshots/${inside}` };
}
