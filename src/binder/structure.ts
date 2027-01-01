import { BINDER_FOLDERS } from './binder-item.ts';
import type { BinderItem, BinderItemType } from './binder-item.ts';
import type { DocumentReads } from '../document/document.ts';
import {
  adaptiveTitleAsync,
  binderTitle,
  labelName,
  sectionTypeName,
  statusName,
} from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { placedTypes } from '../compile/placed-types.ts';

/** A binder item as `binder show` reports it, with names in place of IDs. */
export interface StructureItem {
  /** Its binder ID. */
  id: string;
  /** What kind of item it is. */
  type: BinderItemType;
  /** The binder title, or the title Scrivener derives for an untitled item. */
  title: string;
  /** Whether it has no binder title of its own. */
  untitled: boolean;
  /** A folder of any kind, not a document. */
  folder: boolean;
  /** The binder's own folders stay where they are. */
  movable: boolean;
  /** Whether the compile includes it. */
  includeInCompile: boolean;
  /** The name of its section type, set by hand or from the structure. */
  sectionType?: string;
  /** The name of its label. */
  label?: string;
  /** The name of its status. */
  status?: string;
  /** Set on the project's Templates folder, and left out on every other item. */
  templatesFolder?: true;
  /** The binder ID of the template that its new subdocuments come from, when it has one. */
  defaultTemplate?: string;
  /** Custom metadata, by field title. */
  custom: Record<string, string>;
  /** The items under it, in binder order. */
  children: StructureItem[];
}

/**
 * The project's binder, in binder order, with names in place of IDs. It reads the documents of
 * untitled items alone, one after another.
 *
 * @param project - The project.
 * @param documents - Its documents, as promises, for the titles of untitled items.
 * @param titleOf - Gives the title of an item, for a caller that does otherwise where a read fails.
 * @returns The items at the top of the binder, each with those under it.
 */
export async function projectStructureAsync(
  project: Project,
  documents: DocumentReads,
  titleOf = (item: BinderItem): Promise<string> => adaptiveTitleAsync(item, documents),
): Promise<StructureItem[]> {
  const describe = await describer(project);
  const structureOf = async (items: BinderItem[]): Promise<StructureItem[]> => {
    const described: StructureItem[] = [];
    for (const item of items) {
      const title = await titleOf(item);
      described.push(describe(item, title, await structureOf(item.children)));
    }
    return described;
  };
  return await structureOf(project.binder);
}

/** What describes an item of a project, from its title and the items under it. */
async function describer(project: Project) {
  const fieldTitles = new Map(project.customFields.map((field) => [field.id, field.title]));

  const placed = placedTypes(project);
  return (item: BinderItem, title: string, children: StructureItem[]): StructureItem => {
    const result: StructureItem = {
      id: item.id,
      type: item.type,
      title,
      untitled: binderTitle(item) === undefined,
      folder: item.type.endsWith('Folder'),
      movable: !BINDER_FOLDERS.has(item.type),
      includeInCompile: item.metadata?.includeInCompile === true,
      custom: Object.fromEntries(
        Object.entries(item.metadata?.custom ?? {}).map(([id, value]) => [
          fieldTitles.get(id) ?? id,
          value,
        ]),
      ),
      children,
    };
    const sectionType = sectionTypeName(project, item.metadata?.sectionType?.id || placed(item).id);
    if (sectionType) {
      result.sectionType = sectionType;
    }
    const label = labelName(project, item);
    if (label) {
      result.label = label;
    }
    const status = statusName(project, item);
    if (status) {
      result.status = status;
    }
    if (item.id === project.templateFolderId) {
      result.templatesFolder = true;
    }
    if (item.defaultChildTemplateId) {
      result.defaultTemplate = item.defaultChildTemplateId;
    }
    return result;
  };
}

/** The first items of a binder's structure, and how many items it has in all. */
export interface LimitedStructure {
  /** The first items in binder order, an item before those under it, each with only those kept. */
  items: StructureItem[];
  /** The number of items in the whole structure. */
  total: number;
}

/**
 * The first `limit` items of a structure, in binder order: an item comes before the items under
 * it. An item keeps only the items under it that the limit takes.
 *
 * @param structure - The structure, as `projectStructureAsync` gives it.
 * @param limit - The number of items to keep.
 * @returns The items kept, and the number of items in the whole structure.
 */
export function limitStructure(structure: StructureItem[], limit: number): LimitedStructure {
  const count = (items: StructureItem[]): number =>
    items.reduce((sum, item) => sum + 1 + count(item.children), 0);
  let left = limit;
  const kept = (items: StructureItem[]): StructureItem[] =>
    items.flatMap((item) => {
      if (left === 0) {
        return [];
      }
      left -= 1;
      return [{ ...item, children: kept(item.children) }];
    });
  return { items: kept(structure), total: count(structure) };
}
