/**
 * The section types of a section copied from one project into another: the type each item takes
 * where it was, and the type each copy gets by hand, only where it would take another otherwise.
 */
import { emptyMetadata } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { setItemMetadata } from '../binder/item-metadata.ts';
import { shownTitle } from '../binder/item-refused.ts';
import { binderIndex } from './held-index.ts';
import { sectionTypeId } from './project.ts';
import type { BinderIndex, Project } from './project.ts';

/** The section type a copy is to compile with: its level in the target, its type and its default. */
export interface ChosenType {
  now: number;
  type: string | undefined;
  childDefault: string | undefined;
}

/**
 * An item's level, as the compile counts it: how many items it is under. That holds in a front or
 * back matter folder too, wherever the folder is. An item at the top of the binder is under none,
 * and no item is at -1.
 *
 * @param index - The binder's index.
 * @param item - The item, or none.
 */
export function levelIn(index: BinderIndex, item: BinderItem | undefined): number {
  let level = item ? 0 : -1;
  for (let up = item && index.parents.get(item); up; up = index.parents.get(up)) {
    level += 1;
  }
  return level;
}

/** The section type the nearest folder above gives its subdocuments. None when none does. */
export function inheritedType(index: BinderIndex, item: BinderItem | undefined) {
  for (let up = item; up; up = index.parents.get(up)) {
    const type = up.metadata?.sectionType?.childDefault;
    if (type !== undefined) {
      return type;
    }
  }
  return undefined;
}

/**
 * Each item of a section, with its level as the compile counts it, the section type it compiles
 * with, and the one it gives its subdocuments.
 *
 * @param project - The project.
 * @param section - The top item of the section.
 */
export function sectionTypes(project: Project, section: BinderItem) {
  const index = binderIndex(project.binder);
  const typed = new Map<
    string,
    { level: number; type: string | undefined; childDefault: string | undefined }
  >();
  const walk = (item: BinderItem, inherited: string | undefined) => {
    const childDefault = item.metadata?.sectionType?.childDefault;
    const level = levelIn(index, item);
    typed.set(item.id, {
      level,
      type: sectionTypeId(project, item, level, inherited),
      childDefault,
    });
    const below = childDefault ?? inherited;
    for (const child of item.children) {
      walk(child, below);
    }
  };
  walk(section, inheritedType(index, index.parents.get(section)));
  return typed;
}

/** A copied item whose section type its project does not list, and the type that it takes instead. */
export interface UnlistedType {
  /** The item's title, or the start of its text where it has none, as the binder shows it. */
  title: string;
  /** The name of the section type that its copy takes, or none where it takes none. */
  type: string | undefined;
}

/**
 * The items of a section whose section type the project does not list.
 *
 * @param project - The project that the section is in.
 * @param items - The items of the section.
 * @param typed - What `sectionTypes` gives for the section.
 * @param taken - What `sectionTypes` gives for the copy in a new project, whose items keep their IDs.
 */
export async function unlistedTypes(
  project: Project,
  items: readonly BinderItem[],
  typed: ReturnType<typeof sectionTypes>,
  taken: ReturnType<typeof sectionTypes>,
): Promise<UnlistedType[]> {
  const names = new Map(project.sectionTypes.definitions.map(({ id, name }) => [id, name]));
  const nameOf = (type: string | undefined) => (type === undefined ? undefined : names.get(type));
  const unlisted = items.filter(({ id }) => {
    const { type } = typed.get(id)!;
    return type !== undefined && nameOf(type) === undefined;
  });
  return await Promise.all(
    unlisted.map(async (item) => ({
      title: await shownTitle(project, item),
      type: nameOf(taken.get(item.id)!.type),
    })),
  );
}

/** Gives a copy its section type by hand only where what it would take otherwise differs. */
export function typeCopy(
  target: Project,
  chosen: Map<string, ChosenType>,
  copyOf: (item: string) => BinderItem,
  item: BinderItem,
  above: string | undefined,
): void {
  const { now, type, childDefault } = chosen.get(item.id)!;
  const copy = copyOf(item.id);
  const { sectionType: _own, ...metadata } = copy.metadata ?? emptyMetadata();
  setItemMetadata(copy, metadata);
  const byHand = Boolean(item.metadata?.sectionType?.id);
  const stamped =
    type !== undefined && (byHand || sectionTypeId(target, copy, now, above) !== type);
  if (stamped || childDefault !== undefined) {
    const own = stamped ? type : '';
    const sectionType = childDefault === undefined ? { id: own } : { id: own, childDefault };
    setItemMetadata(copy, { ...metadata, sectionType });
  }
  for (const child of item.children) {
    typeCopy(target, chosen, copyOf, child, childDefault ?? above);
  }
}
