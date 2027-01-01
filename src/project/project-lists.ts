/** What a project lets its items be: its labels, statuses and custom fields. */
import { emptyMetadata } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { setCustomValue, setItemMetadata } from '../binder/item-metadata.ts';
import { EditError, isBlank } from '../edit/edit-pieces.ts';
import { inAnyCase } from './in-any-case.ts';
import { flatten, NONE_ID } from './project.ts';
import type { Project } from './project.ts';
import type {
  ScrivxColor,
  CustomField,
  CustomFieldType,
  Label,
  LabelSettings,
  ListOption,
  StatusSettings,
} from './scrivx.ts';
import { SHORT_DATE } from './date-types.ts';

/** The colours a label takes in turn, soft enough for text to sit on. */
const LABEL_COLORS: ScrivxColor[] = [
  [0.7, 0.89, 0.97],
  [0.72, 0.95, 0.7],
  [1.0, 0.89, 0.65],
  [0.99, 0.79, 0.65],
  [0.99, 0.7, 0.73],
  [0.96, 0.77, 1.0],
];

/** A list of names with the entry that means none of them first, each by a number as its ID. */
function numbered<Entry extends { id: string }>(
  none: Entry,
  names: string[],
  make: (id: string, name: string, at: number) => Entry,
) {
  return [none, ...names.map((name, at) => make(String(at), name, at))];
}

/**
 * Gives the project these labels, in place of what it had. The entry for none stays first. The
 * function numbers the labels from 0, each in the next colour.
 *
 * @param project - The project, whose label list changes in place.
 * @param names - The labels' names, in order.
 */
export function setLabels(
  { labelSettings }: Pick<Project, 'labelSettings'>,
  names: string[],
): void {
  const none = labelSettings.labels.find(({ id }) => id === NONE_ID)!;
  labelSettings.labels = numbered<Label>(none, names, (id, name, at) => ({
    id,
    name,
    color: LABEL_COLORS[at % LABEL_COLORS.length]!,
  }));
}

/**
 * Gives the project these statuses, in place of what it had. The entry for none stays first. The
 * function numbers the statuses from 0.
 *
 * @param project - The project, whose status list changes in place.
 * @param names - The statuses' names, in order.
 */
export function setStatuses(
  { statusSettings }: Pick<Project, 'statusSettings'>,
  names: string[],
): void {
  const none = statusSettings.statuses.find(({ id }) => id === NONE_ID)!;
  statusSettings.statuses = numbered(none, names, (id, name) => ({ id, name }));
}

/** How many items use each entry of a project's lists, by ID. */
export interface ListUses {
  /** How many items have each label, by its ID. */
  labels: Record<string, number>;
  /** How many items have each status, by its ID. */
  statuses: Record<string, number>;
  /** How many items hold a value in each custom field, by its ID. */
  fields: Record<string, number>;
  /** A list field's options, by the field's ID. */
  options: Record<string, Record<string, number>>;
}

function counted(counts: Record<string, number>, id: string) {
  counts[id] = (counts[id] ?? 0) + 1;
}

/**
 * How many items use each label, status, custom field and list option.
 *
 * @param project - The project, or anything with its binder and custom fields.
 * @returns The counts. They leave out an entry that no item uses.
 */
export function listUses({ binder, customFields }: Pick<Project, 'binder' | 'customFields'>) {
  const uses: ListUses = { labels: {}, statuses: {}, fields: {}, options: {} };
  const lists = new Set(customFields.filter(({ type }) => type === 'List').map(({ id }) => id));
  for (const { metadata } of flatten(binder)) {
    if (metadata?.labelId !== undefined) {
      counted(uses.labels, metadata.labelId);
    }
    if (metadata?.statusId !== undefined) {
      counted(uses.statuses, metadata.statusId);
    }
    for (const [field, value] of Object.entries(metadata?.custom ?? {})) {
      counted(uses.fields, field);
      if (lists.has(field)) {
        counted((uses.options[field] ??= {}), value);
      }
    }
  }
  return uses;
}

/**
 * A new entry for a list, numbered after those there are, as Scrivener numbers them.
 *
 * @param entries - The list's entries.
 * @param name - The new entry's name.
 * @returns The entry, its ID one more than the highest there is, or `0` for the first.
 */
export function newListEntry(entries: ListOption[], name: string): ListOption {
  return { id: String(Math.max(-1, ...entries.map(({ id }) => Number(id))) + 1), name };
}

/**
 * A new label, in the next colour. `labels` holds the entry for none.
 *
 * @param labels - The project's labels, with the entry for none.
 * @param name - The new label's name.
 * @returns The label, numbered as `newListEntry` numbers one. The function does not add it to the
 *   list.
 */
export function newLabel(labels: Label[], name: string): Label {
  const color = LABEL_COLORS[(labels.length - 1) % LABEL_COLORS.length]!;
  return { ...newListEntry(labels, name), color };
}

/**
 * Refuses names the project could not tell apart, as a choice goes by its name. `told` gives
 * what tells a name apart, where that is not the name as written.
 */
function refuseNames(kind: string, kinds: string, names: string[], told = (name: string) => name) {
  if (names.some(isBlank)) {
    throw new EditError(`A ${kind} needs a name.`);
  }
  const tellers = names.map(told);
  const repeated = names.find((_, at) => tellers.indexOf(tellers[at]!) !== at);
  if (repeated !== undefined) {
    throw new EditError(`Two ${kinds} have the name "${repeated}".`);
  }
}

/** The IDs that stay of a list whose items are about to follow it, with its entry for none. */
function keptIds(kind: string, kinds: string, title: string, entries: ListOption[]) {
  if (isBlank(title)) {
    throw new EditError(`The ${kind} list needs a title.`);
  }
  refuseNames(
    kind,
    kinds,
    entries.map(({ name }) => name),
  );
  if (!entries.some(({ id }) => id === NONE_ID)) {
    throw new EditError(`The ${kind} list must keep its entry for none.`);
  }
  return new Set(entries.map(({ id }) => id));
}

/** Clears an ID the list no longer has from every item. */
function clearGone(
  { binder }: Pick<Project, 'binder'>,
  key: 'labelId' | 'statusId',
  kept: Set<string>,
) {
  for (const item of flatten(binder)) {
    const { [key]: id, ...rest } = item.metadata ?? emptyMetadata();
    if (id !== undefined && !kept.has(id)) {
      setItemMetadata(item, rest);
    }
  }
}

/**
 * Gives the project this label list. Items with a label it lost have none. A default it lost
 * becomes none.
 *
 * @param project - The project, changed in place.
 * @param settings - The label list.
 * @throws {@link EditError} When the list has no title, a label has no name, two share a name, or
 *   the entry for none is gone.
 */
export function setLabelSettings(
  project: Pick<Project, 'binder' | 'labelSettings'>,
  settings: LabelSettings,
) {
  const kept = keptIds('label', 'labels', settings.title, settings.labels);
  clearGone(project, 'labelId', kept);
  project.labelSettings = {
    ...settings,
    defaultId: kept.has(settings.defaultId) ? settings.defaultId : NONE_ID,
  };
}

/**
 * Gives the project this status list. Items with a status it lost have none. A default it lost
 * becomes none.
 *
 * @param project - The project, changed in place.
 * @param settings - The status list.
 * @throws {@link EditError} When the list has no title, a status has no name, two share a name, or
 *   the entry for none is gone.
 */
export function setStatusSettings(
  project: Pick<Project, 'binder' | 'statusSettings'>,
  settings: StatusSettings,
) {
  const kept = keptIds('status', 'statuses', settings.title, settings.statuses);
  clearGone(project, 'statusId', kept);
  project.statusSettings = {
    ...settings,
    defaultId: kept.has(settings.defaultId) ? settings.defaultId : NONE_ID,
  };
}

/**
 * Gives a new item the label and status the project starts items with.
 *
 * @param project - The project, or anything with its label and status lists.
 * @param item - The item, changed in place. The function sets no default of none on it.
 */
export function giveDefaults(
  { labelSettings, statusSettings }: Pick<Project, 'labelSettings' | 'statusSettings'>,
  item: BinderItem,
) {
  const { defaultId: labelId } = labelSettings;
  const { defaultId: statusId } = statusSettings;
  setItemMetadata(item, {
    ...emptyMetadata(),
    ...item.metadata,
    ...(labelId === NONE_ID ? {} : { labelId }),
    ...(statusId === NONE_ID ? {} : { statusId }),
  });
}

/** A field's ID, as Scrivener makes one from its title, kept apart from those there are. */
function fieldId(title: string, fields: CustomField[]) {
  const made = title.toLowerCase().replaceAll(/[^a-z0-9]/g, '') || 'field';
  const taken = new Set(fields.map(({ id }) => id));
  let id = made;
  for (let next = 2; taken.has(id); next += 1) {
    id = `${made}${next}`;
  }
  return id;
}

/** What a field of each type holds beside its ID and title, as Scrivener writes a new one. */
const FIELD_SHAPES: Record<CustomFieldType, Partial<CustomField>> = {
  Text: { wraps: false, align: 'Left' },
  Checkbox: { defaultChecked: false },
  List: { listOptions: { none: 'None', options: [] } },
  Date: { dateType: SHORT_DATE, dateFormat: '' },
};

const shaped = (id: string, title: string, type: CustomFieldType): CustomField => ({
  id,
  type,
  title,
  ...structuredClone(FIELD_SHAPES[type]),
});

/**
 * A new field among these, with what Scrivener gives a new field of its type.
 *
 * @param fields - The project's fields, which its ID must differ from.
 * @param title - The field's title.
 * @param type - The field's type.
 * @returns The field, its ID made from its title. The function does not add it to the list.
 */
export function newCustomField(fields: CustomField[], title: string, type: CustomFieldType) {
  return shaped(fieldId(title, fields), title, type);
}

/**
 * A field made another type: its ID and title stay, and what its old type held goes.
 *
 * @param field - The field.
 * @param type - The type it becomes.
 * @returns A new field, with what Scrivener gives a new field of that type.
 */
export const retypedField = ({ id, title }: CustomField, type: CustomFieldType) =>
  shaped(id, title, type);

/**
 * Adds a field, and gives back its ID. Two fields cannot share a title.
 *
 * @param project - The project, which takes the field last among its fields.
 * @param title - The field's title.
 * @param type - The field's type, `Text` by default.
 * @returns The new field's ID.
 * @throws {@link EditError} When a field already has the title, in any case.
 *
 * @example
 * ```ts
 * const id = addCustomField(project, 'Draft', 'Checkbox');
 * ```
 */
export function addCustomField(
  { customFields }: Pick<Project, 'customFields'>,
  title: string,
  type: CustomFieldType = 'Text',
): string {
  if (customFields.some((field) => inAnyCase(field.title, title))) {
    throw new EditError(`The project already has a custom field "${title}".`);
  }
  const field = newCustomField(customFields, title, type);
  customFields.push(field);
  return field.id;
}

/** Whether an item's value still means anything in the field as it now is. */
function valueStays(was: CustomField, now: CustomField | undefined, value: string) {
  if (now?.type !== was.type) {
    return false;
  }
  return now.type !== 'List' || now.listOptions!.options.some(({ id }) => id === value);
}

/**
 * Gives the project these fields, in this order. A field keeps its ID, so its values follow a
 * new title. Items lose their value in a field that went, changed type, or lost that option. A
 * field that went is no longer the field that names the compile's files.
 *
 * @param project - The project, changed in place.
 * @param fields - The fields.
 * @throws {@link EditError} When a field or a list option has no name, or two fields, in any
 *   case, or two options of one field, share a name.
 */
export function setCustomFields(
  project: Pick<Project, 'binder' | 'customFields'> & Partial<Pick<Project, 'compileSettings'>>,
  fields: CustomField[],
) {
  refuseNames(
    'custom field',
    'custom fields',
    fields.map(({ title }) => title),
    (title) => title.toLowerCase(),
  );
  for (const { title, listOptions } of fields) {
    refuseNames(
      `choice of ${title}`,
      `choices of ${title}`,
      (listOptions?.options ?? []).map(({ name }) => name),
    );
  }
  const now = new Map(fields.map((field) => [field.id, field]));
  for (const was of project.customFields) {
    for (const item of flatten(project.binder)) {
      const value = item.metadata?.custom[was.id];
      if (value !== undefined && !valueStays(was, now.get(was.id), value)) {
        setCustomValue(item, was.id, undefined);
      }
    }
  }
  project.customFields = fields;
}

/**
 * The project's section types, labels, statuses, custom fields and styles, with how many items use
 * each label, status, field and list choice.
 *
 * @param project - The project.
 * @returns The lists, each style without its sample, and the uses from `listUses`.
 */
export const projectLists = (project: Project) => ({
  /** The section types, and which each kind of item takes at each level. */
  sectionTypes: project.sectionTypes,
  /** The label list. */
  labels: project.labelSettings,
  /** The status list. */
  statuses: project.statusSettings,
  /** The custom metadata fields. */
  fields: project.customFields,
  /** The styles, each without its sample. */
  styles: project.styles.map(({ format: _sample, ...style }) => style),
  /** How many items use each entry, from `listUses`. */
  uses: listUses(project),
});
