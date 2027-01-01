/** The metadata of an item, as a section layout writes it. */
import type { BinderItem } from '../binder/binder-item.ts';
import { KEYWORD_SEPARATOR, keywordTitles } from '../project/keyword-titles.ts';
import {
  checkboxValue,
  CHOOSE_DATE_FORMAT,
  customDate,
  isChecked,
  listValueName,
} from '../project/custom-field-values.ts';
import type { CustomField } from '../project/scrivx.ts';
import { labelName, NO_LABEL, NO_STATUS, statusName } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { dateLanguage } from './date-language.ts';
import type { CompileInput } from '../project/model.ts';
import { settingStop } from './register/setting-stop.ts';
import { stampMoment, styledDate } from '../xml/dates.ts';
import type { DateStyle } from '../xml/dates.ts';

/**
 * A layout's metadata: created and modified dates, status and label, the item's keywords when it
 * has any, then its custom fields. Each is one tabbed line, as Scrivener 3.5.2 writes it.
 *
 * @throws {@link UnsupportedError} When the item has a date that its field's format cannot write.
 */
export function metadataPart(input: CompileInput, item: BinderItem, layout: string): string {
  const { project } = input;
  const language = dateLanguage(input);
  const custom = project.customFields.flatMap((field): [string, string][] => {
    const value = fieldLine(field, item.metadata?.custom[field.id], language, layout);
    return value === undefined ? [] : [[field.title, value]];
  });
  return [
    ['Created', longDateTime(item.created, language)],
    ['Modified', longDateTime(item.modified, language)],
    ['Status', statusName(project, item) ?? NO_STATUS],
    ['Label', labelName(project, item) ?? NO_LABEL],
    ...layoutKeywords(project, item),
    ...custom,
  ]
    .map(([name, value]) => `\t${name}:\t${value}`)
    .join('\n');
}

/**
 * What the line of a custom field says. A list and a checkbox have a line on every item, with `None`
 * and `No` where nobody chose. A text and a date have one only where the item has a value.
 */
function fieldLine(
  field: CustomField,
  value: string | undefined,
  language: string,
  layout: string,
): string | undefined {
  if (field.type === 'List') {
    return listValueName(field, value);
  }
  if (field.type === 'Checkbox') {
    return checkboxValue(isChecked(field, value));
  }
  if (!value || field.type === 'Text') {
    return value || undefined;
  }
  const date = customDate(field, value, language);
  if (date === undefined) {
    throw settingStop(
      'section-layouts/metadata',
      `metadata in section layout "${layout}" with the Date field "${field.title}", whose date or format it cannot write`,
      CHOOSE_DATE_FORMAT,
    );
  }
  return date;
}

/**
 * The Keywords line of a layout's metadata: the item's keywords by title, in the item's own order.
 * An item with none has no line.
 */
function layoutKeywords(project: Project, item: BinderItem): [string, string][] {
  const titles = keywordTitles(project, item);
  return titles.length > 0 ? [['Keywords', titles.join(KEYWORD_SEPARATOR)]] : [];
}

/** How a layout's metadata writes a date. */
const LONG_DATE_TIME: DateStyle = { dateStyle: 'long', timeStyle: 'short' };

/** A binder date (`2026-10-31 01:13:04 -0400`) as `October 31, 2026 at 1:13 AM`. */
const longDateTime = (stamp: string, language: string): string =>
  styledDate(stampMoment(stamp), LONG_DATE_TIME, language);
