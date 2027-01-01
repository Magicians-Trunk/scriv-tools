/**
 * What `mac-dates.ts` asks macOS's date formatter of each language: the fields that have names, the
 * days that have one name each, the styles, the time zones and the samples.
 */
import { wallOf } from '../src/xml/date-fields.ts';
import { SEASONS } from '../src/xml/zone-fields.ts';
import type { Asked, MacStyle } from './mac-formatter.ts';

/** The styles of macOS: none, short, medium, long and full. */
const NONE = 0;
const SHORT = 1;
const SIZES = [SHORT, 2, 3, 4];
const DATE_STYLES: MacStyle[] = SIZES.map((size) => [size, NONE]);
const TIME_STYLES: MacStyle[] = SIZES.map((size) => [NONE, size]);
const DATE_TIME_STYLES: MacStyle[] = SIZES.map((size) => [size, SHORT]);

const DAY_MS = 24 * 60 * 60 * 1000;

/** The moment of the samples, which the test of the table has too. */
const SAMPLE = Date.parse('2026-09-15T14:05:09Z');

/** The days from noon of one, one after another. */
const daysFrom = (first: string, count: number): number[] =>
  Array.from({ length: count }, (_, day) => Date.parse(`${first}T12:00:00Z`) + day * DAY_MS);

/** The seven days of a week, from Sunday. */
const WEEK = daysFrom('2026-01-04', 7);

/** The days of a month, whose numbers have each digit. */
const MONTH = daysFrom('2026-01-01', 31);

/** More days than any calendar has in a year. */
const YEAR = daysFrom('2026-01-01', 400);

const MONTHS = 12;
const MONTHS_IN_QUARTER = 3;

/** The calendars of macOS that a language has as its own, by the names that `Intl` has. */
export const CALENDARS: Readonly<Record<string, string>> = {
  gregorian: 'gregory',
  buddhist: 'buddhist',
  persian: 'persian',
  'islamic-umalqura': 'islamic-umalqura',
};

/** A day of each month of a calendar, from its first month. */
function monthsOf(calendar: string): number[] {
  const numbers = YEAR.map((day) => wallOf({ at: new Date(day), timeZone: 'UTC' }, calendar).month);
  return Array.from({ length: MONTHS }, (_, month) => YEAR[numbers.indexOf(month + 1)]!);
}

/** A day of each quarter of a year, by a day of each of its months. */
const quartersOf = (months: readonly number[]): number[] =>
  months.filter((_, month) => month % MONTHS_IN_QUARTER === 0);

const MONTHS_IN = Object.entries(CALENDARS).map(
  ([mac, calendar]) => [mac, monthsOf(calendar)] as const,
);

/** A time of day on 2 January 2026. */
const timeAt = (time: string): number => Date.parse(`2026-01-02T${time}:00Z`);

/** The middle of each hour of a day, when no hour is noon or midnight. */
const HALF_HOURS = Array.from({ length: 24 }, (_, hour) =>
  timeAt(`${String(hour).padStart(2, '0')}:30`),
);

/** The fields that name a part of a day. */
export const PERIODS = ['B', 'BBBB', 'BBBBB'];

/** What ends the name in a pattern that has the minute after it. */
export const NAME_END = '\n';

const inEach = (fields: string[], days: number[]): [string, number[]][] =>
  fields.map((field) => [field, days]);

/** The names that a language has, by the field and the days that have one name each. */
export const NAMES: Asked['names'] = [
  ...inEach(['E', 'EEEE', 'EEEEE', 'EEEEEE', 'ccc', 'cccc', 'ccccc', 'cccccc'], WEEK),
  ...inEach(['a', 'aaaa', 'aaaaa'], [timeAt('02:00'), timeAt('15:00')]),
  ...inEach(['b', 'bbbb', 'bbbbb', ...PERIODS], [timeAt('00:00'), timeAt('12:00')]),
  ...inEach(['G', 'GGGG', 'GGGGG'], [SAMPLE]),
];

/** The names that a language has by the months of its calendar. */
export const NAMES_BY_MONTH: Asked['namesByCalendar'] = Object.fromEntries(
  MONTHS_IN.map(([calendar, months]) => [
    calendar,
    [
      ...inEach(['MMM', 'MMMM', 'MMMMM', 'LLL', 'LLLL', 'LLLLL'], months),
      ...inEach(['QQQ', 'QQQQ', 'QQQQQ', 'qqq', 'qqqq', 'qqqqq'], quartersOf(months)),
    ],
  ]),
);

/** The numbers that a date in a style can write in digits of its own. */
const NUMBERS: Asked['numbersByCalendar'] = Object.fromEntries(
  MONTHS_IN.map(([calendar, months]) => [
    calendar,
    [...inEach(['y'], [SAMPLE]), ...inEach(['M'], months), ...inEach(['d'], MONTH)],
  ]),
);

/** The time zones that `Intl` has. */
export const ZONES = Intl.supportedValuesOf('timeZone');

/** What ends the short name of a time zone, and the long one. */
const ZONE_PATTERN = `z${NAME_END}zzzz`;

/** The names that show whether a language has the same ones in a region, by their fields. */
export const TELLING = [
  'EEEEEE',
  'EEEE',
  'aaaaa',
  'BBBB',
  'QQQ',
  'QQQQ',
  'MMM',
  'MMMM',
  'LLLL',
  'GGGG',
];

const TELLING_PATTERN = TELLING.join(NAME_END);

const SAMPLE_PATTERN = 'EEEEEE|QQQ|QQQQ|MMM|LLLL|G|a|b|B|yy|e';

export const asked: Asked = {
  names: NAMES,
  namesByCalendar: NAMES_BY_MONTH,
  numbersByCalendar: NUMBERS,
  periods: PERIODS.map((field) => [`${field}'${NAME_END}'m`, HALF_HOURS]),
  midnight: timeAt('00:00'),
  styles: [...DATE_STYLES, ...TIME_STYLES, ...DATE_TIME_STYLES],
  sample: SAMPLE,
  samplePatterns: [SAMPLE_PATTERN, TELLING_PATTERN],
  zones: ZONES,
  zonePattern: ZONE_PATTERN,
  seasons: SEASONS.map((season) => season.getTime()),
};
