/**
 * A project's custom fields and their choices, found and changed by name or ID, as the Custom
 * Metadata pane of Project Settings does.
 */
import { z } from 'zod';
import { EditError, NotFoundError } from '../edit/edit-pieces.ts';
import { named } from '../compile/format-names.ts';
import { AlreadyDifferentError, alreadyAsAsked } from '../project/already-there.ts';
import { inAnyCase } from '../project/in-any-case.ts';
import type { Project } from '../project/project.ts';
import {
  addCustomField,
  newListEntry,
  retypedField,
  setCustomFields,
} from '../project/project-lists.ts';
import { DATE_TYPES } from '../project/date-types.ts';
import { CUSTOM_FIELD_TYPES, scrivxColorSchema } from '../project/scrivx.ts';
import type { CustomField, CustomFieldType, ListOption } from '../project/scrivx.ts';
import { withEntry, without, renamed } from './list-entries.ts';
import type { EntryChange } from './list-entries.ts';

/**
 * The custom field with an ID. None stops, and says what there is.
 *
 * @param project - The project.
 * @param id - The field's ID.
 * @returns The field.
 * @throws {@link EditError} When the project has no field of that ID.
 */
export function customFieldWithId({ customFields }: Project, id: string): CustomField {
  const found = customFields.find((field) => field.id === id);
  if (found) {
    return found;
  }
  const held = customFields.map((field) => `${field.id} (${field.title})`).join(', ');
  throw new NotFoundError(
    'custom field',
    `There is no custom field with the ID "${id}". There are: ${held}`,
  );
}

/** The schema of the settings a custom field has by its type. */
const fieldSettingsSchema = z.object({
  /** Whether a Text field wraps its text. */
  wraps: z.boolean().optional(),
  /** The colour of a Text field's text, or `none` for no colour. */
  color: z.union([scrivxColorSchema, z.literal('none')]).optional(),
  /** Whether a Checkbox field is ticked on items that have no value. */
  defaultChecked: z.boolean().optional(),
  /** What a List field shows for an item with no choice made. */
  none: z.string().optional(),
  /** Whether a Date field records new dates with no time zone. */
  absolute: z.boolean().optional(),
  /** How a Date field shows its dates: the short date, or its custom format. */
  dateType: z.literal(DATE_TYPES).optional(),
  /** A Date field's custom format, a date pattern such as `yyyy-MM-dd`. */
  dateFormat: z.string().optional(),
});

/** The settings a custom field has by its type. */
type FieldSettings = z.infer<typeof fieldSettingsSchema>;

/** The schema of what a change gives a custom field: only what it gives changes. */
export const customFieldChangeSchema = fieldSettingsSchema.extend({
  /** Its new title. */
  title: z.string().optional(),
  /** A new type clears the field's values, and the old type's settings with them. */
  type: z.literal(CUSTOM_FIELD_TYPES).optional(),
  /** Its new place in the list, from 0. */
  at: z.number().optional(),
});

/** What a change gives a custom field. See `customFieldChangeSchema`. */
export type CustomFieldChange = z.infer<typeof customFieldChangeSchema>;

/** The type of field each setting belongs to, and what a refusal calls it. */
const FIELD_SETTINGS: readonly [keyof FieldSettings, CustomFieldType, string][] = [
  ['wraps', 'Text', 'Wrapping'],
  ['color', 'Text', 'A colour'],
  ['defaultChecked', 'Checkbox', 'A tick by default'],
  ['none', 'List', 'A name for no choice'],
  ['absolute', 'Date', 'A date that ignores time zones'],
  ['dateType', 'Date', 'A date format'],
  ['dateFormat', 'Date', 'A custom date format'],
];

/** A field with the settings a change gives it. One for a field of another type stops. */
function withSettings(field: CustomField, change: FieldSettings): CustomField {
  const changed = { ...field };
  for (const [setting, type, words] of FIELD_SETTINGS) {
    if (change[setting] !== undefined && field.type !== type) {
      throw new EditError(`${words} is for a ${type} field, and this is a ${field.type} field.`);
    }
  }
  const { wraps, color, defaultChecked, none, absolute, dateType, dateFormat } = change;
  if (wraps !== undefined) {
    changed.wraps = wraps;
  }
  if (color === 'none') {
    delete changed.color;
  } else if (color !== undefined) {
    changed.color = color;
  }
  if (defaultChecked !== undefined) {
    changed.defaultChecked = defaultChecked;
  }
  if (none !== undefined) {
    changed.listOptions = { ...field.listOptions!, none };
  }
  if (absolute !== undefined) {
    changed.absolute = absolute;
  }
  if (dateType !== undefined) {
    changed.dateType = dateType;
  }
  if (dateFormat !== undefined) {
    changed.dateFormat = dateFormat;
  }
  return changed;
}

/**
 * Changes a custom field: its title, which its values follow, its type, its place or its settings.
 *
 * @param project - The project, changed in place.
 * @param id - The field's ID.
 * @param change - What changes. What it leaves out stays.
 * @throws {@link EditError} When there is no such field, or a setting is for another type of field.
 */
export function changeCustomField(project: Project, id: string, change: CustomFieldChange): void {
  const was = customFieldWithId(project, id);
  const { title = was.title, type = was.type, at, ...settings } = change;
  const typed = type === was.type ? was : retypedField(was, type);
  const changed = { ...withSettings(typed, settings), title };
  setCustomFields(project, withEntry(project.customFields, changed, at));
}

/**
 * Removes a custom field, and its value from every item.
 *
 * @param project - The project, changed in place.
 * @param id - The field's ID.
 * @throws {@link EditError} When there is no such field.
 */
export function removeCustomField(project: Project, id: string): void {
  setCustomFields(project, without(project.customFields, customFieldWithId(project, id)));
}

/** A List field, by ID, and its choices. */
function choicesOf(project: Project, id: string) {
  const field = customFieldWithId(project, id);
  if (!field.listOptions) {
    throw new EditError(`"${field.title}" is not a List field.`);
  }
  return { field, listOptions: field.listOptions, options: field.listOptions.options };
}

function setChoices(project: Project, id: string, options: ListOption[]): void {
  const { field, listOptions } = choicesOf(project, id);
  const changed = { ...field, listOptions: { ...listOptions, options } };
  setCustomFields(project, withEntry(project.customFields, changed, undefined));
}

/**
 * Adds a choice to a List field, last unless given a place.
 *
 * @param project - The project, changed in place.
 * @param id - The List field's ID.
 * @param name - The new choice.
 * @param at - Its place in the list, from 0.
 * @throws {@link EditError} When there is no such List field.
 * @throws {@link AlreadyDifferentError} When the field has the choice, at a different place. One at
 *   the place given, or with no place given, stays as it is.
 */
export function addFieldChoice(project: Project, id: string, name: string, at?: number): void {
  const { options } = choicesOf(project, id);
  if (alreadyAsAsked(options, name, 'choice', at)) {
    return;
  }
  setChoices(project, id, withEntry(options, newListEntry(options, name), at));
}

/**
 * Renames a choice of a List field, which keeps its items, or moves it in the list.
 *
 * @param project - The project, changed in place.
 * @param id - The List field's ID.
 * @param choiceName - The choice's name now.
 * @param change - Its new name or place.
 * @throws {@link EditError} When there is no such List field or choice.
 */
export function changeFieldChoice(
  project: Project,
  id: string,
  choiceName: string,
  change: EntryChange,
): void {
  const { options } = choicesOf(project, id);
  const choice = renamed(options, named(options, choiceName, 'choice'), change.name, 'choice');
  setChoices(project, id, withEntry(options, choice, change.at));
}

/**
 * Removes a choice of a List field, and clears it from the items that chose it.
 *
 * @param project - The project, changed in place.
 * @param id - The List field's ID.
 * @param choiceName - The choice's name.
 * @throws {@link EditError} When there is no such List field or choice.
 */
export function removeFieldChoice(project: Project, id: string, choiceName: string): void {
  const { options } = choicesOf(project, id);
  setChoices(project, id, without(options, named(options, choiceName, 'choice')));
}

/**
 * Adds a custom field at a place in the list, last with no place, and gives back its ID. A field
 * with the title already, of the type and at the place given, stays as it is.
 *
 * @param project - The project, changed in place.
 * @param title - The field's title.
 * @param type - Its type. Text for a new field if left out, and any type for a field already there.
 * @param at - Its place in the list, from 0.
 * @returns The ID of the new field, or of the field already there.
 * @throws {@link AlreadyDifferentError} When the project has a field of that title, in any case,
 *   with a different title, type or place.
 */
export function addCustomFieldAt(
  project: Project,
  title: string,
  type?: CustomFieldType,
  at?: number,
): string {
  const held = project.customFields.findIndex((field) => inAnyCase(field.title, title));
  const field = project.customFields[held];
  if (field) {
    const differences = [
      ...(field.title === title ? [] : [`Its title is "${field.title}".`]),
      ...(type === undefined || type === field.type
        ? []
        : [`Its type is ${field.type}, not ${type}.`]),
      ...(at === undefined || at === held ? [] : [`Its place is ${held}, not ${at}.`]),
    ];
    if (differences.length > 0) {
      throw new AlreadyDifferentError('custom field', title, differences);
    }
    return field.id;
  }
  const id = addCustomField(project, title, type);
  changeCustomField(project, id, { at });
  return id;
}
