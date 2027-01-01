/** The section type that each item takes from its place in the binder. */
import type { BinderItem } from '../binder/binder-item.ts';
import { indexBinder, structureTypeId } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { levelIn } from '../project/section-types.ts';
import type { FormatAssignment } from './compile-settings.ts';

/** The section type an item takes from its place, and the group above that gives it, if one does. */
export interface PlacedType {
  /** The section type's ID, or `undefined` where the project gives none. */
  id: string | undefined;
  /** The nearest group above that gives its subdocuments a section type. */
  from?: BinderItem;
}

/** The front and back matter folders, by ID, of a format's assignment. */
export const matterIds = ({ frontMatter, backMatter }: FormatAssignment): Set<string> =>
  new Set([frontMatter, backMatter].filter((folder) => folder !== undefined));

/**
 * The section type each item takes from its place, whatever it has by hand, as the compile places
 * it: by its level in the binder, in a front or back matter folder too. The section type the
 * nearest group above gives its subdocuments comes first. The inspector, the binder's structure and
 * project search all go by it, so they show the type the compile gives.
 *
 * @param project - The project, read once for its binder.
 * @returns The type an item takes from its place, by one walk up from it.
 */
export function placedTypes(project: Project): (item: BinderItem) => PlacedType {
  const index = indexBinder(project.binder);
  return (item) => {
    let from: BinderItem | undefined;
    for (let up = index.parents.get(item); up && !from; up = index.parents.get(up)) {
      from = up.metadata?.sectionType?.childDefault === undefined ? undefined : up;
    }
    const inherited = from?.metadata?.sectionType?.childDefault;
    const id = structureTypeId(project, item, levelIn(index, item), inherited);
    return from === undefined ? { id } : { id, from };
  };
}
