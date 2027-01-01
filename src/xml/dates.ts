import type { Moment } from './date-fields.ts';
import { calendarOf, formatDate } from './date-patterns.ts';
import { hasMacDates, patternIn } from './mac-dates.ts';
import type { StyleSize } from './mac-dates.ts';

/** The style of a date, of a time, or of a date with a short time. */
export type DateStyle =
  | { dateStyle: StyleSize; timeStyle?: 'short' }
  | { dateStyle?: undefined; timeStyle: StyleSize };

/** US English, the language of the samples that Scrivener compiled. */
export const LOCALE = 'en-US';

/** Date and time styles, by placeholder size. */
export const DATE_STYLES = {
  short: { dateStyle: 'short' },
  medium: { dateStyle: 'medium' },
  long: { dateStyle: 'long' },
  full: { dateStyle: 'full' },
} as const satisfies Record<StyleSize, DateStyle>;

export const TIME_STYLES = {
  short: { timeStyle: 'short' },
  medium: { timeStyle: 'medium' },
  long: { timeStyle: 'long' },
  full: { timeStyle: 'full' },
} as const satisfies Record<StyleSize, DateStyle>;

/** The placeholders of today's date and time that take a style. */
export const TODAY_STYLES: ReadonlyMap<string, DateStyle> = new Map(
  Object.entries({
    date: DATE_STYLES.short,
    shortdate: DATE_STYLES.short,
    mediumdate: DATE_STYLES.medium,
    longdate: DATE_STYLES.long,
    fulldate: DATE_STYLES.full,
    time: TIME_STYLES.short,
    shorttime: TIME_STYLES.short,
    mediumtime: TIME_STYLES.medium,
    longtime: TIME_STYLES.long,
    fulltime: TIME_STYLES.full,
  }),
);

/** The placeholders of a part of today's date, each with the date pattern that writes it. */
export const TODAY_PATTERNS: ReadonlyMap<string, string> = new Map(
  Object.entries({
    year: 'yyyy',
    month: 'MMMM',
    longmonth: 'MMMM',
    shortmonth: 'MMM',
    numericalmonth: 'MM',
    shortnumericalmonth: 'M',
    day: 'd',
    shortday: 'd',
    longday: 'dd',
    weekday: 'EEEE',
    longweekday: 'EEEE',
    shortweekday: 'EEE',
  }),
);

/**
 * A date or time in a language's own style, as macOS writes it. In a calendar that is not the
 * language's own, such as `en-US-u-ca-hebrew` asks for, it is as this program's `Intl` writes it.
 *
 * @param moment - The moment, and its time zone.
 * @param style - The style.
 * @param language - The language and region, such as `fr-FR`.
 * @returns The date or time.
 */
export function styledDate(moment: Moment, style: DateStyle, language: string): string {
  const { mac, isOwn } = calendarOf(language);
  return isOwn
    ? formatDate(
        moment,
        patternIn(mac, style.dateStyle, style.timeStyle),
        language,
        style.dateStyle,
      )
    : moment.at.toLocaleString(language, { ...style, timeZone: moment.timeZone });
}

/** The language and region that this program runs in, such as `fr-FR`. Node's follows `LANG`. */
export const localLanguage = (): string => new Intl.DateTimeFormat().resolvedOptions().locale;

/** Whether a text names a language that dates can be written in, such as `fr` or `fr-FR`. */
export function isLanguage(language: string): boolean {
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(language).length > 0 && hasMacDates(language);
  } catch {
    return false;
  }
}

/** A binder date as Scrivener stores it (`2026-10-31 01:13:04 -0400`), in its stamp's time zone. */
export function stampDate(stamp: string): Date {
  const parts = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(stamp);
  if (!parts) {
    throw new Error(`Unreadable binder date: "${stamp}"`);
  }
  const [year, month, day, hour, minute, second] = parts.slice(1).map(Number);
  return new Date(year!, month! - 1, day, hour, minute, second);
}

/** A number as two digits. */
const two = (value: number) => String(value).padStart(2, '0');

/** The sign and the hours that start a stamp's offset: the `-04` of `-0400`. */
const ZONE_HOURS = 3;

const MINUTE_MS = 60 * 1000;

/** The digits of a stamp's year. */
const YEAR_DIGITS = 4;

/**
 * A date as Scrivener stamps one, in local time with its offset: `2026-10-31 01:13:04 -0400`.
 *
 * @param date - The moment to stamp.
 * @param offset - The offset to write it in, in minutes east of UTC. This machine's offset at that
 *   moment by default.
 * @returns The stamp: the same for the same moment and offset on every machine.
 */
export function dateStamp(date: Date, offset = -date.getTimezoneOffset()): string {
  const sign = offset < 0 ? '-' : '+';
  const zone = `${sign}${two(Math.floor(Math.abs(offset) / 60))}${two(Math.abs(offset) % 60)}`;
  const at = new Date(date.getTime() + offset * MINUTE_MS);
  const year = String(at.getUTCFullYear()).padStart(YEAR_DIGITS, '0');
  const day = `${year}-${two(at.getUTCMonth() + 1)}-${two(at.getUTCDate())}`;
  const time = `${two(at.getUTCHours())}:${two(at.getUTCMinutes())}:${two(at.getUTCSeconds())}`;
  return `${day} ${time} ${zone}`;
}

/**
 * The offset a stamp is written in, in minutes east of UTC, as `dateStamp` takes it: -240 for
 * `2026-10-31 01:13:04 -0400`.
 *
 * @throws Error When the stamp ends in no offset.
 */
export function stampOffset(stamp: string): number {
  const parts = / ([-+])(\d{2})(\d{2})$/.exec(stamp);
  if (!parts) {
    throw new Error(`Unreadable binder date: "${stamp}"`);
  }
  const [, sign, hours, minutes] = parts;
  return (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
}

/** The moment a stamp as `dateStamp` writes it names, to say which of two is later. */
export function stampTime(stamp: string): number {
  const [day, time, zone = ''] = stamp.split(' ');
  return Date.parse(`${day}T${time}${zone.slice(0, ZONE_HOURS)}:${zone.slice(ZONE_HOURS)}`);
}

/**
 * The moment of a binder date, as Scrivener stamps one. It is in this computer's time zone where the
 * stamp's offset is this computer's too, which gives the zone its name. Any other is in the offset
 * of the stamp, so its date and time are the stamp's on every machine.
 */
export function stampMoment(stamp: string): Moment {
  const at = new Date(stampTime(stamp));
  const minutes = stampOffset(stamp);
  if (-at.getTimezoneOffset() === minutes) {
    return { at };
  }
  const size = Math.abs(minutes);
  const zone = `${minutes < 0 ? '-' : '+'}${two(Math.floor(size / 60))}:${two(size % 60)}`;
  return { at, timeZone: zone };
}
