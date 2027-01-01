/** What a compile warns of about its compile group and its contents filter. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { CompileInput } from '../project/model.ts';
import { draftFolder, NONE_ID } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import type { Collection } from '../project/scrivx.ts';
import { oddCheckboxes } from '../project/search-warnings.ts';
import type { SearchWarning } from '../project/search-warnings.ts';
import { NO_LIST_VALUE, SELECTION_TYPE } from './compile-settings.ts';
import type { CompileFilter } from './compile-settings.ts';
import { isSearch, searched } from './compile-search.ts';
import type { CompileClock, SearchUse } from './compile-search.ts';
import { filterSetting } from './contents-filter.ts';
import type { Matches } from './contents-filter.ts';
import type { ListedGroup } from './group-setting.ts';
import { groupSetting } from './group-setting.ts';
import type { SettingId } from './register/setting-id.ts';
import { settingLabel } from './register/setting-stop.ts';

/** A warning about a setting. */
const about = (setting: SettingId, message: string) => `${settingLabel(setting)}: ${message}`;

/** What a filter goes by that the project does not have, or nothing where it has it. */
function goneFrom(filter: CompileFilter, project: Project): string | undefined {
  switch (filter.field) {
    case 'selection':
      return undefined;
    case 'custom': {
      const field = project.customFields.find(({ id }) => id === filter.fieldId);
      if (field === undefined) {
        return 'custom field';
      }
      const options = field.type === 'Checkbox' ? undefined : (field.listOptions?.options ?? []);
      const isGone = options?.every(({ id }) => id !== filter.value);
      return isGone && filter.value !== NO_LIST_VALUE ? 'option of the field' : undefined;
    }
    default: {
      const listed = {
        label: project.labelSettings.labels,
        status: project.statusSettings.statuses,
        collection: project.collections,
      }[filter.field];
      const isThere = listed.some(({ id }) => id === filter.value);
      return isThere || filter.value === NONE_ID ? undefined : filter.field;
    }
  }
}

/** The warning of a box that holds neither of its two values. */
const oddBox = (setting: SettingId, { customFields }: Project, { field, value }: SearchWarning) =>
  about(
    setting,
    `The Checkbox field "${customFields.find(({ id }) => id === field)!.title}" holds the value "${value}", which is neither Yes nor No. The compile took it as No.`,
  );

/** What a search that ran warns of. */
async function searchWarnings(
  input: CompileInput,
  collection: Collection,
  use: SearchUse,
  clock: CompileClock,
): Promise<string[]> {
  const { boxes } = await searched(input, collection, use, clock);
  return boxes.map((box) => oddBox(use, input.project, box));
}

/** The warnings of a filter on No Label or No Status: each document whose own is gone. */
function lostWarnings(
  filter: Extract<CompileFilter, { value: string }>,
  { labelSettings, statusSettings }: Project,
  items: readonly BinderItem[],
  setting: SettingId,
): string[] {
  const [key, listed] =
    filter.field === 'label'
      ? (['labelId', labelSettings.labels] as const)
      : (['statusId', statusSettings.statuses] as const);
  return items.flatMap(({ id: item, title = item, metadata }) => {
    const held = metadata?.[key];
    return held === undefined || held === NONE_ID || listed.some(({ id }) => id === held)
      ? []
      : [
          about(
            setting,
            `"${title}" has the ${filter.field} with the ID ${held}, which the project no longer has. The filter does not match it, and no sample shows whether Scrivener's does.`,
          ),
        ];
  });
}

/** The documents that a filter narrows. */
interface Narrowed {
  /** The documents of the compile group, whatever the scope says. */
  every: readonly BinderItem[];
  /** Those of them that the scope takes. */
  scoped: readonly BinderItem[];
  /** What the filter matches. */
  matches: Matches;
}

/**
 * What a contents filter warns of.
 *
 * @param input - The model as the compile reads it.
 * @param filter - The filter.
 * @param narrowed - The documents that it narrows, and what it matches.
 * @param clock - When the compile runs.
 */
export async function filterWarnings(
  input: CompileInput,
  filter: CompileFilter,
  { every, scoped, matches }: Narrowed,
  clock: CompileClock,
): Promise<string[]> {
  const { project } = input;
  const setting = filterSetting(filter, project);
  const said: string[] = [];
  if (filter.field === 'selection' && ![undefined, SELECTION_TYPE].includes(filter.type)) {
    const text = `The project's file gives the filter the type "${filter.type}", and no sample shows which filter has that type. The compile took it as Documents in Current Selection.`;
    said.push(about(setting, text));
  }
  const gone = goneFrom(filter, project);
  if (gone !== undefined) {
    const text = `The project no longer has the ${gone} that the filter goes by. Choose another value for the filter, or turn it off.`;
    said.push(about(setting, text));
  }
  if (filter.field === 'collection') {
    const held = project.collections.find(({ id }) => id === filter.value);
    if (held && isSearch(held)) {
      said.push(...(await searchWarnings(input, held, 'contents/filter-search', clock)));
    }
  } else if (filter.field === 'custom') {
    const odd = scoped
      .flatMap((item) =>
        oddCheckboxes(project, item, (place) => 'id' in place && place.id === filter.fieldId),
      )
      .slice(0, 1);
    said.push(...odd.map((box) => oddBox(setting, project, box)));
  } else if (filter.field !== 'selection' && filter.value === NONE_ID) {
    said.push(...lostWarnings(filter, project, scoped, setting));
  }
  if (!scoped.some(matches)) {
    const what = every.some(matches)
      ? 'only documents that “Documents to include” leaves out'
      : 'no document in the compile group';
    const effect = filter.keep ? 'Include leaves out every document' : 'Exclude leaves out none';
    said.push(about(setting, `The filter matches ${what}, so ${effect}.`));
  }
  return said;
}

/**
 * What a compile group with a list of items warns of.
 *
 * @param input - The model as the compile reads it.
 * @param group - The group.
 * @param chosen - The binder IDs of its items.
 * @param clock - When the compile runs.
 */
export async function groupWarnings(
  input: CompileInput,
  group: ListedGroup,
  chosen: readonly string[],
  clock: CompileClock,
): Promise<string[]> {
  const { project } = input;
  const setting = groupSetting(project, group);
  const said: string[] = [];
  if (chosen.includes(draftFolder(project).id)) {
    const text =
      'The compile group has the Draft folder in it. The compile leaves it out, since it never writes the text of the Draft folder itself.';
    said.push(about(setting, text));
  }
  const held = project.collections.find(({ id }) => group.kind === 'collection' && id === group.id);
  if (held && isSearch(held)) {
    said.push(...(await searchWarnings(input, held, 'contents/group-search', clock)));
  }
  return said;
}
