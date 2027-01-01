/** The dates of a language as the table has them, from what macOS's date formatter answers. */
import {
  firstIn,
  nameIn,
  patternIn,
  periodsIn,
  SAME_NAMES,
  STYLE_SIZES,
} from '../src/xml/mac-dates.ts';
import type { Band, MacDates, ZoneNames } from '../src/xml/mac-dates.ts';
import { ruledZoneName, SEASONS } from '../src/xml/zone-fields.ts';
import type { Read, ReadInRegion } from './mac-formatter.ts';
import { CALENDARS, NAME_END, PERIODS, ZONES } from './mac-questions.ts';

/** Whether two values are the same as JSON. */
export const isSame = (one: unknown, other: unknown): boolean =>
  JSON.stringify(one) === JSON.stringify(other);

/** The numbering system of each digit for zero, in the names that `Intl` takes. */
const NUMBERING = new Map(
  Intl.supportedValuesOf('numberingSystem').map((name) => [
    new Intl.NumberFormat(`en-u-nu-${name}`).format(0),
    name,
  ]),
);

/** The numbering system of some numbers, by the zero in one of them. */
const systemOf = (numbers: readonly string[]): string | undefined =>
  [...NUMBERING].find(([zero]) => numbers.some((number) => number.includes(zero)))?.[1];

/** The names of the time zones that macOS has in a language, where they are not Node's. */
function ownZones(language: string, zones: Read['zones']): ZoneNames[] {
  const alike = new Map<string, string[]>();
  for (const [at, zone] of ZONES.entries()) {
    const written = SEASONS.flatMap((season) => {
      const given = { moment: { at: season, timeZone: zone }, language };
      return [ruledZoneName(given, zone, 'short'), ruledZoneName(given, zone, 'long')];
    });
    const called = zones[at]!.flatMap((names) => names.split(NAME_END));
    if (!isSame(written, called)) {
      const names = JSON.stringify(
        called.map((name, place) => (name === written[place] ? null : name)),
      );
      alike.set(names, [...(alike.get(names) ?? []), zone]);
    }
  }
  return [...alike].map(([names, each]) => [each.join(' '), JSON.parse(names)]);
}

/** What a language says that the languages that it falls back to do not say. */
export function withoutKnown(above: MacDates[], dates: MacDates): MacDates {
  const own: MacDates = {};
  const chain = [own, ...above];
  // The names inside a date come before the ones alone, which mostly are the same.
  const ordered = Object.entries(dates.names ?? {}).toSorted(
    ([a], [b]) => Number(SAME_NAMES.has(a)) - Number(SAME_NAMES.has(b)),
  );
  for (const [field, names] of ordered) {
    if (!isSame(nameIn(chain, field), names)) {
      own.names = { ...own.names, [field]: names };
    }
  }
  for (const [field, bands] of Object.entries(dates.periods ?? {})) {
    if (!isSame(periodsIn(chain, field), bands)) {
      own.periods = { ...own.periods, [field]: bands };
    }
  }
  const isKnown = (key: keyof MacDates, value: unknown) =>
    value === undefined || isSame(firstIn(above, key), value);
  const { ca, nu, first, min, date, time, join, digits, zones } = dates;
  const newDate = Object.fromEntries(
    STYLE_SIZES.flatMap((size) =>
      above.length > 0 && patternIn(above, size) === date![size] ? [] : [[size, date![size]]],
    ),
  );
  return {
    ...(isKnown('ca', ca) ? {} : { ca }),
    ...(isKnown('nu', nu) ? {} : { nu }),
    ...(isKnown('first', first) ? {} : { first }),
    ...(isKnown('min', min) ? {} : { min }),
    ...(isSame(newDate, {}) ? {} : { date: newDate }),
    ...(isKnown('time', time) ? {} : { time }),
    ...(isKnown('join', join) ? {} : { join }),
    // The digits go with the patterns that they are for.
    ...(digits === undefined || isSame(newDate, {}) ? {} : { digits }),
    ...(isKnown('zones', zones) || isSame(firstIn(above, 'zones') ?? [], zones) ? {} : { zones }),
    ...own,
  };
}

/** The names of the 24 hours of a day, as the bands of hours that share one. */
const bandsOf = (hours: readonly string[]): Band[] =>
  hours.flatMap((name, hour): Band[] => (name === hours[hour - 1] ? [] : [[hour, name]]));

/** The place of the date and of the time in a pattern that has both. */
function joinOf(both: string, date: string, time: string): string {
  const join = both.replace(date, '{1}').replace(time, '{0}');
  if (
    join.replace('{1}', date).replace('{0}', time) !== both ||
    !/\{1\}.*\{0\}|\{0\}.*\{1\}/.test(join)
  ) {
    throw new Error(`No date and time in ${both}`);
  }
  return join;
}

/** The patterns of a language, as the table has them. */
export function patternsOf({ patterns }: ReadInRegion): Pick<MacDates, 'date' | 'time' | 'join'> {
  const sizes = STYLE_SIZES.length;
  const time = patterns.slice(sizes, sizes * 2);
  return {
    date: Object.fromEntries(STYLE_SIZES.map((size, at) => [size, patterns[at]!])),
    time,
    join: STYLE_SIZES.map((_, at) => joinOf(patterns[sizes * 2 + at]!, patterns[at]!, time[0]!)),
  };
}

/** The dates of a language, as the table has them. */
export function datesOf(tag: string, read: Read): MacDates & Required<Pick<MacDates, 'ca' | 'nu'>> {
  const ca = CALENDARS[read.calendar];
  const nu = systemOf([read.midnight]);
  if (ca === undefined || nu === undefined) {
    throw new Error(`No name for the calendar or the digits of ${tag}`);
  }
  const digits = Object.entries(read.styleNumbers).map(([field, numbers]) => [
    field,
    systemOf(numbers) ?? numbers,
  ]);
  return {
    names: read.names,
    periods: Object.fromEntries(
      PERIODS.map((field, at) => [
        field,
        bandsOf(read.periods[at]!.map((name) => name.split(NAME_END)[0]!)),
      ]),
    ),
    ca,
    nu,
    first: read.first,
    min: read.min,
    ...patternsOf(read),
    digits: digits.length > 0 ? Object.fromEntries(digits) : undefined,
  };
}

/** The dates of a language with its names of time zones, whose comparison takes the most time. */
export function withZones(tag: string, read: Read): MacDates {
  const dates = datesOf(tag, read);
  return { ...dates, zones: ownZones(`${tag}-u-ca-${dates.ca}-nu-${dates.nu}`, read.zones) };
}
