/** The contents filter that a project's compile settings hold once it changes. */
import { isSelectionType, SELECTION_TYPE } from './compile-settings.ts';
import type { CompileFilter } from './compile-settings.ts';
import type { ContentFilter } from './compile-xml.ts';

/** A contents filter as the settings file holds one: on, and it leaves out what matches. */
export function writtenFilter(
  was: ContentFilter,
  filter: CompileFilter | undefined,
): ContentFilter {
  if (!filter) {
    return { ...was, state: 'Off' };
  }
  const on = { ...was, state: 'On', exclude: filter.keep !== true };
  if (filter.field === 'selection') {
    return isSelectionType(was.type) ? on : { ...on, type: SELECTION_TYPE };
  }
  if (filter.field === 'custom') {
    return { ...on, type: 'Custom', metadataFilterId: filter.fieldId, metadataId: filter.value };
  }
  if (filter.field === 'label') {
    return { ...on, type: 'Label', label: filter.value };
  }
  if (filter.field === 'status') {
    return { ...on, type: 'Status', status: filter.value };
  }
  return { ...on, type: 'Collection', collectionId: filter.value };
}
