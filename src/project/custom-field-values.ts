/** What an item holds in a custom field, in the forms Scrivener writes. */
import { formatDate } from '../xml/date-patterns.ts';
import { DATE_STYLES, dateStamp, styledDate, TIME_STYLES } from '../xml/dates.ts';
import type { DateStyle } from '../xml/dates.ts';
import { CUSTOM_DATE, MEDIUM_DATE_TIME } from './date-types.ts';
import type { DateType } from './date-types.ts';
import type { CustomField } from './scrivx.ts';
import { UnsupportedError } from './unsupported.ts';

/** `2026-10-05 15:02:00.00000 +0200`, or with no zone in a field that ignores time zones. */
const STORED_DATE = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})(?:\.\d+)?(?: ([+-]\d{2})(\d{2}))?$/;

const twoDigits = (value: number) => String(value).padStart(2, '0');

/** The years that a date and time picker holds, and that Scrivener's four digits write. */
const YEARS = { first: 1, last: 9999, digits: 4 };

/** A date in this machine's time, as a date and time picker holds it. */
const pickerTime = (date: Date) =>
  `${String(date.getFullYear()).padStart(YEARS.digits, '0')}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}` +
  `T${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}:${twoDigits(date.getSeconds())}`;

/**
 * Whether a checkbox is ticked for an item. One with no value follows the field's default.
 *
 * @param field - The checkbox field.
 * @param value - What the item holds in it, or `undefined` when it has no value.
 * @returns Whether it is ticked: the value is `Yes`, or, with no value, the field is ticked by default.
 */
export function isChecked({ defaultChecked }: CustomField, value: string | undefined): boolean {
  return value === undefined ? defaultChecked === true : value === 'Yes';
}

/**
 * A checkbox's value, as an item holds it.
 *
 * @param checked - Whether it is ticked.
 * @returns `Yes` or `No`.
 */
export const checkboxValue = (checked: boolean) => (checked ? 'Yes' : 'No');

/**
 * What an item's list field prints: its option's name, or the field's name for none.
 *
 * @param field - The list field.
 * @param value - The ID of the option the item holds, or `undefined` for none.
 * @returns The option's name. When no option has that ID, the field's name for none, or `''`.
 */
export function listValueName({ listOptions }: CustomField, value: string | undefined): string {
  const option = listOptions?.options.find(({ id }) => id === value);
  return option?.name ?? listOptions?.none ?? '';
}

/**
 * The moment of a stored date. One with no zone is in this machine's time.
 *
 * @param stored - The date as the item holds it, such as `2026-10-05 15:02:00.00000 +0200`.
 * @returns The date, or `undefined` for one that Scrivener would not have written, and for one that
 *   is in no year from 1 to 9999 in this machine's time.
 */
export function heldDate(stored: string): Date | undefined {
  const [, day, time, hours, minutes] = STORED_DATE.exec(stored) ?? [];
  const date = new Date(`${day}T${time}${hours === undefined ? '' : `${hours}:${minutes}`}`);
  const year = date.getFullYear();
  return year >= YEARS.first && year <= YEARS.last ? date : undefined;
}

/**
 * A stored date as a date and time picker holds it, or nothing for one Scrivener would not have
 * written. A date with a zone reads in this machine's time, as Scrivener shows it.
 *
 * @param stored - The date as the item holds it, such as `2026-10-05 15:02:00.00000 +0200`.
 * @returns The date as `YYYY-MM-DDTHH:MM:SS`, or `''` where {@link heldDate} gives none.
 */
export function pickerDate(stored: string): string {
  const date = heldDate(stored);
  if (date === undefined) {
    return '';
  }
  const [, day, time, hours] = STORED_DATE.exec(stored)!;
  return hours === undefined ? `${day}T${time}` : pickerTime(date);
}

/** How a Date field shows its dates: its format, and the date pattern of a custom one. */
export interface DateFormat {
  /** The format, one of `DATE_TYPES`. */
  dateType?: string | undefined;
  /** The date pattern of a custom format, such as `yyyy-MM-dd`. */
  dateFormat?: string | undefined;
}

/** The style of each format that spells out no pattern. A time is a short one. */
const DATE_TYPE_STYLES: ReadonlyMap<string | undefined, DateStyle> = new Map(
  Object.entries({
    Short: DATE_STYLES.short,
    Medium: DATE_STYLES.medium,
    Long: DATE_STYLES.long,
    Full: DATE_STYLES.full,
    'Short+Time': { ...DATE_STYLES.short, ...TIME_STYLES.short },
    [MEDIUM_DATE_TIME]: { ...DATE_STYLES.medium, ...TIME_STYLES.short },
    'Long+Time': { ...DATE_STYLES.long, ...TIME_STYLES.short },
    'Full+Time': { ...DATE_STYLES.full, ...TIME_STYLES.short },
    TimeOnly: TIME_STYLES.short,
  } satisfies Record<Exclude<DateType, typeof CUSTOM_DATE>, DateStyle>),
);

/**
 * A date as its field's format prints it: in the style of the format, or by the date pattern of a
 * custom one.
 *
 * @param format - The date field's format.
 * @param date - The date, read in this machine's time.
 * @param language - The language and region to write it in, such as `fr-FR`.
 * @returns The date, or `undefined` for a format that the library does not know, a custom one with
 *   no pattern, and a pattern that the library cannot write.
 */
export function formattedDate(
  { dateType, dateFormat }: DateFormat,
  date: Date,
  language: string,
): string | undefined {
  const style = DATE_TYPE_STYLES.get(dateType);
  if (style) {
    return styledDate({ at: date }, style, language);
  }
  if (dateType !== CUSTOM_DATE || !dateFormat) {
    return undefined;
  }
  try {
    return formatDate({ at: date }, dateFormat, language);
  } catch (error) {
    if (error instanceof UnsupportedError) {
      return undefined;
    }
    throw error;
  }
}

/** What to do where the compile cannot write the date of a custom field. */
export const CHOOSE_DATE_FORMAT =
  'Choose the short date for the field in Project Settings, or another date pattern';

/**
 * The date that an item holds in a Date field, as the field's format prints it.
 *
 * @param field - The date field.
 * @param stored - The date as the item holds it.
 * @param language - The language and region to write it in.
 * @returns The date, or `undefined` for a date or a format that the library cannot read.
 */
export function customDate(
  field: CustomField,
  stored: string,
  language: string,
): string | undefined {
  const date = heldDate(stored);
  return date && formattedDate(field, date, language);
}

/**
 * A picked date as Scrivener stores it for this field.
 *
 * @param field - The date field. One that ignores time zones stores no zone.
 * @param picked - The date as a date and time picker holds it, read in this machine's time.
 * @returns The stored date: `2026-10-05 15:02:00`, or `2026-10-05 15:02:00.00000 +0200` with a zone.
 */
export function storedDate({ absolute }: CustomField, picked: string): string {
  const date = new Date(picked);
  if (absolute === true) {
    return pickerTime(date).replace('T', ' ');
  }
  // The stamp's offset is in whole minutes, so its time goes with that offset and not this machine's.
  const [day, time, zone] = dateStamp(date).split(' ');
  return `${day} ${time}.00000 ${zone}`;
}
