/** The items outside the Trash, by the path that each keeps, and why a file that several keep stays out. */
import type { BinderItem } from '../binder/binder-item.ts';
import { flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import type { ClassifiedSource } from './classified-source.ts';

/** Every item of the project outside the Trash, in binder order. */
export function outsideTrash({ binder }: Pick<Project, 'binder'>): BinderItem[] {
  const trash = flatten(binder.filter(({ type }) => type === 'TrashFolder'));
  const gone = new Set(trash.map(({ id }) => id));
  return flatten(binder).filter(({ id }) => !gone.has(id));
}

/** The items outside the Trash that keep each path in the custom field, in binder order. */
export function itemsByPath(project: Project, field: string): Map<string, BinderItem[]> {
  const byPath = new Map<string, BinderItem[]>();
  for (const item of outsideTrash(project)) {
    const kept = item.metadata?.custom[field];
    if (kept) {
      byPath.set(kept, [...(byPath.get(kept) ?? []), item]);
    }
  }
  return byPath;
}

/** Why a file can't go to its item: more than one keeps its path, and the compile writes none. */
const severalKeep = (file: string, items: readonly BinderItem[]) =>
  `${file}: ${items.length} items keep its path, and the compile writes the file from none of them, so the ingest can't tell which one is the file's: ${items
    .map(({ id, title }) => `"${title ?? ''}" [${id}]`)
    .join(', ')}. Take the path off all but one of them.`;

/** Why each new file whose path more than one item holds stops the ingest. */
export const severalKept = (
  { files }: ClassifiedSource['classification'],
  held: ReadonlySet<string>,
  byPath: ReturnType<typeof itemsByPath>,
): string[] =>
  files.flatMap(({ file }) => {
    const items = held.has(file) ? [] : (byPath.get(file) ?? []);
    return items.length > 1 ? [severalKeep(file, items)] : [];
  });
