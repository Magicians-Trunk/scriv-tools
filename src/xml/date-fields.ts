/** What each field of a date pattern reads: the moment, its numbers, and the parts that `Intl` writes. */

import type { MacChain, MacDates } from './mac-dates.ts';

/** A moment, and the time zone to write it in. */
export interface Moment {
  /** The moment. */
  at: Date;
  /** The time zone, such as `-04:00`. This computer's own by default. */
  timeZone?: string | undefined;
}

/** A field of a pattern: its letter, repeated, such as `EEEE`. */
export interface PatternField {
  letter: string;
  count: number;
}

/** The numbers of a moment's date and time in its time zone. */
export interface Wall {
  year: number;
  /** The month, from 1. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  milliseconds: number;
}

/** The time of a date in UTC, in milliseconds. `Date.UTC` reads a year from 0 to 99 as one of the 1900s. */
export function utcTime({
  year,
  month,
  day,
  hour = 0,
  minute = 0,
  second = 0,
  milliseconds = 0,
}: Pick<Wall, 'year' | 'month' | 'day'> & Partial<Wall>): number {
  const at = new Date(0);
  at.setUTCFullYear(year, month - 1, day);
  return at.setUTCHours(hour, minute, second, milliseconds);
}

/** What writes a field of a pattern. Nothing for a form that the library cannot write. */
export type FieldWriter = (field: PatternField, given: FieldInput) => string | undefined;

/** What the writer of a field reads. */
export interface FieldInput {
  moment: Moment;
  /** The date and time in the Gregorian calendar. */
  wall: Wall;
  /** The date and time in the calendar of the language, as the styles write them. */
  dated: Wall;
  /** That calendar, such as `gregory` or `persian`. */
  calendar: string;
  /** The language, with its calendar and its numbering system. */
  language: string;
  /** What macOS says of the language. */
  mac: MacChain;
  /** Whether macOS's names in the language are of that calendar. */
  isMacCalendar: boolean;
  /** Whether that calendar has the months of macOS's names. */
  hasMonths: boolean;
  /** The names of that calendar's months and eras that `Intl` does not have as macOS does. */
  datedNames: MacDates['datedNames'];
  /** How the date's style writes its numbers, where that is not in the language's own digits. */
  digits: MacDates['digits'];
  /** Whether the time is on the hour, by the fields that the pattern has. */
  isOnHour: boolean;
}

/** The lengths of a name, by how often its letter is there: `MMM`, `MMMM` and `MMMMM`. */
export const SHORT = 3;
export const LONG = 4;
export const NARROW = 5;

/** The one part of a date that a formatter of a language writes. */
export function datePart(
  { moment, language }: Pick<FieldInput, 'moment' | 'language'>,
  options: Intl.DateTimeFormatOptions,
  type: Intl.DateTimeFormatPartTypes,
): string {
  const format = new Intl.DateTimeFormat(language, { ...options, timeZone: moment.timeZone });
  return format
    .formatToParts(moment.at)
    .filter((part) => part.type === type)
    .map(({ value }) => value)
    .join('');
}

/** The numbers of a moment in its time zone, in a calendar. One that names its months has none. */
export function wallOf({ at, timeZone }: Moment, calendar: string): Wall {
  const parts = new Intl.DateTimeFormat(`en-US-u-ca-${calendar}-nu-latn`, {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
    timeZone,
  }).formatToParts(at);
  const numberOf = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: numberOf('year'),
    month: numberOf('month'),
    day: numberOf('day'),
    hour: numberOf('hour'),
    minute: numberOf('minute'),
    second: numberOf('second'),
    milliseconds: at.getUTCMilliseconds(),
  };
}
