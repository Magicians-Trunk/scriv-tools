/** Which documents a contents filter matches. */
import type { BinderItem } from '../binder/binder-item.ts';
import type { CompileInput } from '../project/model.ts';
import { NONE_ID } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { checkboxValue, isChecked } from '../project/custom-field-values.ts';
import type { CompileOptions } from './compile.ts';
import { NO_LIST_VALUE } from './compile-settings.ts';
import type { CompileFilter } from './compile-settings.ts';
import { isSearch, searched } from './compile-search.ts';
import type { CompileClock } from './compile-search.ts';
import type { SettingId } from './register/setting-id.ts';
import { settingStop } from './register/setting-stop.ts';

/** Whether a filter matches a document. */
export type Matches = (item: BinderItem) => boolean;

/** A filter on a custom field. */
type FieldFilter = Extract<
  CompileFilter,
  {
    /** What the filter goes by. */
    field: 'custom';
  }
>;

/** A filter on a label or a status. */
type ListedFilter = Extract<
  CompileFilter,
  {
    /** What the filter goes by. */
    field: 'label' | 'status' | 'collection';
  }
>;

/** The setting of the register that a filter is. */
export function filterSetting(filter: CompileFilter, project: Project): SettingId {
  switch (filter.field) {
    case 'selection':
      return 'contents/filter-selection';
    case 'custom': {
      const field = project.customFields.find(({ id }) => id === filter.fieldId);
      return field?.type === 'Checkbox' ? 'contents/filter-checkbox' : 'contents/filter-list';
    }
    case 'collection': {
      const held = project.collections.find(({ id }) => id === filter.value);
      return held && isSearch(held) ? 'contents/filter-search' : 'contents/filter-collection';
    }
    case 'label':
      return filter.value === NONE_ID ? 'contents/filter-no-label' : 'contents/filter-label';
    default:
      return filter.value === NONE_ID ? 'contents/filter-no-status' : 'contents/filter-status';
  }
}

/** What a filter on a List or a Checkbox field matches. A box that nobody touched has the default. */
function fieldMatches(filter: FieldFilter, project: Project): Matches {
  const { fieldId, value } = filter;
  const field = project.customFields.find(({ id }) => id === fieldId);
  if (field?.type === 'Checkbox') {
    if (value !== checkboxValue(true) && value !== checkboxValue(false)) {
      throw settingStop(
        'contents/filter-checkbox',
        `a contents filter with the value "${value}". No sample shows whether it is Yes or No`,
        'Choose Yes or No with `scriv-tools project choices --set`, or turn the filter off',
      );
    }
    return ({ metadata }) => checkboxValue(isChecked(field, metadata?.custom[fieldId])) === value;
  }
  const isNone =
    value === NO_LIST_VALUE && !field?.listOptions?.options.some(({ id }) => id === value);
  return ({ metadata }) =>
    (metadata?.custom[fieldId] || undefined) === (isNone ? undefined : value);
}

/** What a filter on a label or a status matches. A document with none has No Label or No Status. */
function listedMatches({ field, value }: ListedFilter): Matches {
  const key = field === 'label' ? 'labelId' : 'statusId';
  return ({ metadata }) => (metadata?.[key] ?? NONE_ID) === value;
}

/** The binder IDs that a filter on a collection matches. */
async function collectionIds(
  input: CompileInput,
  filter: ListedFilter,
  clock: CompileClock,
): Promise<readonly string[]> {
  const held = input.project.collections.find(({ id }) => id === filter.value);
  return held && isSearch(held)
    ? (await searched(input, held, 'contents/filter-search', clock)).ids
    : (held?.binderIds ?? []);
}

/**
 * What the compile's contents filter matches. A filter on the current selection matches the
 * selected documents alone, and not those inside them.
 *
 * @param input - The model as the compile reads it.
 * @param options - The selection, and when the compile runs.
 * @returns Whether the filter matches a document, or nothing with no filter.
 * @throws {@link UnsupportedError} When the compile can't tell what the filter matches.
 */
export async function filterMatches(
  input: CompileInput,
  { selection, ...clock }: CompileClock & Pick<CompileOptions, 'selection'>,
): Promise<Matches | undefined> {
  const { project, settings } = input;
  const { filter } = settings;
  if (filter === undefined) {
    return undefined;
  }
  if (filter.field === 'custom') {
    return fieldMatches(filter, project);
  }
  if (filter.field === 'label' || filter.field === 'status') {
    return listedMatches(filter);
  }
  if (filter.field === 'selection' && selection === undefined) {
    throw settingStop(
      'contents/filter-selection',
      'a contents filter on the current selection, and this compile has no selection to go by',
      'Choose another filter, or turn the filter off',
    );
  }
  const ids = new Set(
    filter.field === 'selection' ? selection : await collectionIds(input, filter, clock),
  );
  return ({ id }) => ids.has(id);
}
