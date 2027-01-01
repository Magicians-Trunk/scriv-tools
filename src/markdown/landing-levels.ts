/** The level of the item that each new file of a folder comes in to, before the ingest makes it. */
import * as path from 'pathe';
import type { BinderItem } from '../binder/binder-item.ts';
import { matterIds } from '../compile/placed-types.ts';
import type { FormatAssignment } from '../compile/compile-settings.ts';
import type { Project } from '../project/project.ts';
import { heldItems } from './held-items.ts';
import { outsideTrash } from './items-by-path.ts';
import { nameParts } from './intake-files.ts';

/** Gives the level of the item that a file comes in to, by the file's path from the folder. */
export type LandingLevels = (file: string) => number | undefined;

/** The level of an item under one of a level. */
const below = (level: number | undefined) => (level === undefined ? undefined : level + 1);

/**
 * How many items an item is under, which is the level that the compile gives its title. None for an
 * item in neither the Draft folder nor a front or back matter folder, which does not compile.
 */
export function levelIn(
  parents: ReadonlyMap<BinderItem, BinderItem>,
  matter: ReadonlySet<string>,
  item: BinderItem | undefined,
): number | undefined {
  let level = -1;
  let compiles = false;
  for (let up = item; up !== undefined; up = parents.get(up)) {
    compiles ||= up.type === 'DraftFolder' || matter.has(up.id);
    level += 1;
  }
  return compiles ? level : undefined;
}

/** What the levels read of a model: its binder, and the front and back matter folders of the format. */
export interface LandingModel {
  /** The project whose binder holds the items. */
  project: Pick<Project, 'binder'>;
  /** The project's choices for the format, which name its front and back matter folders. */
  assignment: FormatAssignment;
}

/**
 * The level at which the first section of each file lands, for the classification of a folder that
 * comes in under an item. The compile gives a title as many hashes.
 *
 * @param model - The model that the classification reads.
 * @param parent - The item that new items go under.
 * @param field - The ID of the custom field that holds each path.
 * @param held - The paths of the files that the model's compile writes, as `heldNames` gives them.
 * @returns The level of a file's item. None for a file that the compile writes, whose headings it
 *   says, and none where nothing compiles.
 */
export function landingLevels(
  { project, assignment }: LandingModel,
  parent: BinderItem,
  field: string,
  held: ReadonlySet<string>,
): LandingLevels {
  const { byId, byPath, parents } = heldItems(project, field);
  const kept = new Map(
    outsideTrash(project)
      .map((item) => [item.metadata?.custom[field], item] as const)
      .toReversed(),
  );
  const matter = matterIds(assignment);
  const levelOf = (item: BinderItem | undefined) => levelIn(parents, matter, item);
  const top = levelOf(parent);
  const folderLevel = (folder: string): number | undefined => {
    if (folder === '.') {
      return top;
    }
    const { id } = nameParts(path.basename(folder));
    const found = id === undefined ? byPath.get(folder) : byId.get(id);
    return found === undefined ? below(folderLevel(path.dirname(folder))) : levelOf(found);
  };
  return (file) => {
    if (held.has(file)) {
      return undefined;
    }
    const { id } = nameParts(path.basename(file, path.extname(file)));
    const own = id === undefined ? kept.get(file) : byId.get(id);
    return id === undefined && own === undefined
      ? below(folderLevel(path.dirname(file)))
      : levelOf(own);
  };
}
