/** The items that a compile group of a collection or a selection lists, and the stop on one that it can't take. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { CompileInput } from '../project/model.ts';
import { adaptiveTitleAsync } from '../project/project.ts';
import type { UnsupportedError } from '../project/unsupported.ts';
import type { CompileGroup } from './compile-group.ts';
import { isSearch, searched, stillThere } from './compile-search.ts';
import type { CompileClock } from './compile-search.ts';
import { groupSetting } from './group-setting.ts';
import type { ListedGroup } from './group-setting.ts';
import type { MatterFolders } from './matter-folders.ts';
import type { SettingId } from './register/setting-id.ts';
import { settingStop } from './register/setting-stop.ts';

/** Where an item is that compiles as front or back matter. */
const IN_MATTER = 'the folder of the front or back matter';
/** Where an item is that the person threw away. */
const IN_TRASH = 'the Trash';

/**
 * The binder IDs of the items of a collection or a selection, in its order, each once. An item that
 * the binder no longer has is in no list that Scrivener shows, so it is left out.
 */
export async function chosenIds(
  input: CompileInput,
  group: CompileGroup,
  clock: CompileClock,
  matter: MatterFolders,
): Promise<string[]> {
  if (group.kind !== 'collection' && group.kind !== 'selection') {
    return [];
  }
  const ids = stillThere(input, await listedIds(input, group, clock));
  const folders = matterTaken(input, group, matter);
  for (const id of ids) {
    const item = input.index.byId.get(id)!;
    const where = untakenPlace(input, item, folders);
    if (where !== undefined) {
      const title = await adaptiveTitleAsync(item, input.documents.promises);
      throw outsideStop(groupSetting(input.project, group), title, where);
    }
  }
  return ids;
}

/**
 * The matter folders whose items compile as matter beside the group: those inside the Draft, and each
 * one that a complete manuscript adds. An item of one in the group would compile twice.
 */
const matterTaken = (
  { settings }: CompileInput,
  group: ListedGroup,
  { front, back, moved }: MatterFolders,
): ReadonlySet<BinderItem | undefined> =>
  group.kind === 'collection' && settings.treatAsComplete
    ? new Set([front, back, ...moved])
    : moved;

/** Where an item is that a compile group can't take, or nothing for any other item. */
function untakenPlace(
  { index }: CompileInput,
  item: BinderItem,
  matter: ReadonlySet<BinderItem | undefined>,
): string | undefined {
  for (let up = index.parents.get(item); up; up = index.parents.get(up)) {
    if (matter.has(up)) {
      return IN_MATTER;
    }
    if (up.type === 'TrashFolder') {
      return IN_TRASH;
    }
  }
  return undefined;
}

/** The stop on an item that a compile group can't take. */
function outsideStop(setting: SettingId, title: string, where: string): UnsupportedError {
  const correction =
    setting === 'contents/group-search'
      ? 'Change the search so that it does not find the item, and save the search again'
      : `Move it out of ${where}, or take it out of the compile group`;
  return settingStop(
    setting,
    `a compile group with "${title}" in it, which is in ${where}`,
    correction,
  );
}

/** The binder IDs that a collection or a selection lists. */
async function listedIds(
  input: CompileInput,
  group: ListedGroup,
  clock: CompileClock,
): Promise<readonly string[]> {
  if (group.kind === 'selection') {
    return group.ids;
  }
  const collection = input.project.collections.find((each) => each.id === group.id);
  if (!collection) {
    throw new Error(`The project has no collection ${group.id}.`);
  }
  return isSearch(collection)
    ? (await searched(input, collection, 'contents/group-search', clock)).ids
    : (collection.binderIds ?? []);
}
