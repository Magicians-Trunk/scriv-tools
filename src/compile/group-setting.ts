/** The setting of the register that a compile group with a list of items is. */
import type { Project } from '../project/project.ts';
import type { CompileGroup } from './compile-group.ts';
import { isSearch } from './compile-search.ts';
import type { SettingId } from './register/setting-id.ts';

/** A compile group that lists its items. It alone can be empty, or hold an item outside the Draft. */
export type ListedGroup = Extract<CompileGroup, { kind: 'collection' | 'selection' }>;

/** The setting of the register that a group with a list of items is. */
export function groupSetting({ collections }: Project, group: ListedGroup): SettingId {
  if (group.kind === 'selection') {
    return 'contents/group-selection';
  }
  const search = collections.some((each) => each.id === group.id && isSearch(each));
  return search ? 'contents/group-search' : 'contents/group-collection';
}
