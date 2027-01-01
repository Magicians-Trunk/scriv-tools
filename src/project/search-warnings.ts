/** The warnings of a project search: the Checkbox values it reads as not ticked. */
import type { BinderItem } from '../binder/binder-item.ts';
import { checkboxValue } from './custom-field-values.ts';
import type { Project } from './project.ts';
import type { SearchedPlace } from './project-search.ts';

/**
 * A Checkbox field that an item holds a value in that is neither `Yes` nor `No`. The search reads it
 * as not ticked.
 */
export interface SearchWarning {
  /** The field's ID. */
  field: string;
  /** The value, as the item holds it. */
  value: string;
}

/** Whether a Checkbox field's value is one that Scrivener does not write: neither Yes nor No. */
const isOddCheck = (value: string | undefined) =>
  value !== undefined && value !== checkboxValue(true) && value !== checkboxValue(false);

/** Each Checkbox field that the search looks in and that holds another value than Yes or No. */
export function oddCheckboxes(
  project: Project,
  item: BinderItem,
  looked: (place: SearchedPlace) => boolean,
): SearchWarning[] {
  const custom = item.metadata?.custom ?? {};
  return project.customFields
    .filter(({ id, type }) => type === 'Checkbox' && looked({ field: 'CustomMetaData', id }))
    .filter(({ id }) => isOddCheck(custom[id]))
    .map(({ id }) => ({ field: id, value: custom[id]! }));
}

/** Tells `onWarning` of each warning, once for each field. */
export function warnOnce(onWarning: ((warning: SearchWarning) => void) | undefined) {
  const warned = new Set<string>();
  return (warning: SearchWarning) => {
    if (!warned.has(warning.field)) {
      warned.add(warning.field);
      onWarning?.(warning);
    }
  };
}
