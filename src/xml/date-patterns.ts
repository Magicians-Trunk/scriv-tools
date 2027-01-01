/**
 * Dates in a Unicode date pattern, such as `EEEE d MMMM yyyy`, as macOS writes one: the field symbols
 * of Unicode Technical Standard 35, part 4, in the language given.
 */
import { UnsupportedError } from '../project/unsupported.ts';
import { datePart, LONG, NARROW, SHORT, utcTime, wallOf } from './date-fields.ts';
import type { FieldInput, FieldWriter, Moment, PatternField, Wall } from './date-fields.ts';
import { digitsIn, firstIn, macDates, nameIn, periodsIn } from './mac-dates.ts';
import type { MacChain, StyleSize } from './mac-dates.ts';
import { isoOffset, isoOffsetOrZ, namedZone, offset, shortZone, zone } from './zone-fields.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK = 7;
const NOON = 12;
const HOURS = 24;
const MONTHS_IN_QUARTER = 3;

/** The Julian day of 1 January 1970. */
const JULIAN_EPOCH = 2_440_588;

/** The most digits that a number can have. */
const MOST_DIGITS = 21;

/** The calendar of the Gregorian dates, and the one whose years are the Gregorian ones and 543 more. */
const GREGORIAN = new Set(['gregory', 'iso8601']);
const GREGORIAN_YEARS = new Set([...GREGORIAN, 'buddhist']);

/** The calendars whose years the library counts days and weeks through: those that macOS gives a region. */
const COUNTED_YEARS = new Set([...GREGORIAN_YEARS, 'persian', 'islamic-umalqura']);

/** The days from 1 January 1970 to a date. */
const dayNumber = (year: number, month: number, day: number): number =>
  utcTime({ year, month, day }) / DAY_MS;

/** The fewest days that a month and a year of a calendar have. */
const SHORTEST_MONTH = 29;
const SHORTEST_YEAR = 354;

/** The first day from a number of days on, by steps, that starts a year in a calendar. */
function newYearFrom(days: number, step: number, calendar: string): number {
  const { month: name, day } = wallOf({ at: new Date(days * DAY_MS), timeZone: 'UTC' }, calendar);
  return name === 1 && day === 1 ? days : newYearFrom(days + step, step, calendar);
}

/** The day that a year starts on and the one that the next year starts on, in days from 1970. */
function yearAround({ wall, dated, calendar }: FieldInput): { start: number; end: number } {
  if (GREGORIAN_YEARS.has(calendar)) {
    return { start: dayNumber(wall.year, 1, 1), end: dayNumber(wall.year + 1, 1, 1) };
  }
  const passed = (dated.month - 1) * SHORTEST_MONTH + dated.day - 1;
  const start = newYearFrom(today(wall) - passed, -1, calendar);
  return { start, end: newYearFrom(start + SHORTEST_YEAR, 1, calendar) };
}

/** The days from 1 January 1970 to the date. */
const today = ({ year, month, day }: Wall): number => dayNumber(year, month, day);

/** The day of the year of the calendar of the dates, from 1. */
const dayOfYear = (given: FieldInput): number => today(given.wall) - yearAround(given).start + 1;

/** How many days the day of the week is after the first one of the language's week. */
function dayOfWeek({ year, month, day }: Wall, mac: MacChain): number {
  const weekday = new Date(utcTime({ year, month, day })).getUTCDay();
  return (weekday - (firstIn(mac, 'first')! - 1) + WEEK) % WEEK;
}

/** The week of a year or a month that a day is in, by the language's rule for the first week. */
function weekOf(dayOfPeriod: number, weekday: number, mac: MacChain): number {
  const start = (((weekday - dayOfPeriod + 1) % WEEK) + WEEK) % WEEK;
  const firstWeek = WEEK - start >= firstIn(mac, 'min')! ? 1 : 0;
  return Math.floor((dayOfPeriod - 1 + start) / WEEK) + firstWeek;
}

/** The week of the year, and the year that the week belongs to. */
function weekOfYear(given: FieldInput): { week: number; year: number } {
  const { wall, dated, calendar, mac } = given;
  const { start, end } = yearAround(given);
  // The week's year in the Buddhist calendar is the Gregorian one, as macOS writes it.
  const { year: ownYear } = GREGORIAN_YEARS.has(calendar) ? wall : dated;
  const day = today(wall);
  const weekday = dayOfWeek(wall, mac);
  const week = weekOf(day - start + 1, weekday, mac);
  if (week === 0) {
    const before = newYearFrom(start - SHORTEST_YEAR, -1, calendar);
    return { week: weekOf(day - before + 1, weekday, mac), year: ownYear - 1 };
  }
  // The last days of a year can be in the first week of the next one.
  return weekOf(day - end + 1, weekday, mac) > 0
    ? { week: 1, year: ownYear + 1 }
    : { week, year: ownYear };
}

/**
 * A number in the digits of the language, or in those of the date's style, with at least as many as
 * the field has letters.
 */
function digits(value: number, { letter, count }: PatternField, given: FieldInput): string {
  const own = given.digits?.[letter];
  if (Array.isArray(own)) {
    return own[value - 1]!;
  }
  const language = own === undefined ? given.language : `en-u-nu-${own}`;
  return new Intl.NumberFormat(language, {
    minimumIntegerDigits: Math.min(count, MOST_DIGITS),
    useGrouping: false,
  }).format(value);
}

/** A writer of a number of the date or the time, in the calendar of the language. */
const numeric =
  (value: (wall: Wall) => number): FieldWriter =>
  (field, given) => {
    const number = value(given.dated);
    return Number.isNaN(number) ? undefined : digits(number, field, given);
  };

/** A writer that the other calendars have no writer for, as the library knows only Gregorian years. */
const inCalendars =
  (calendars: ReadonlySet<string>, writer: FieldWriter): FieldWriter =>
  (field, given) =>
    calendars.has(given.calendar) ? writer(field, given) : undefined;

/** A writer of a number that counts days or weeks through a year. */
const inYear = (value: (given: FieldInput) => number): FieldWriter =>
  inCalendars(COUNTED_YEARS, (field, given) => digits(value(given), field, given));

/** The lengths of a name that `Intl` writes. */
type NameLength = 'short' | 'long' | 'narrow';

/** A moment, and the language to name its month or its era in. */
type NamedMoment = Pick<FieldInput, 'moment' | 'language'>;

/** The length of a name that a count of letters asks for, for the forms that `Intl` writes. */
function nameLength(count: number): NameLength | undefined {
  if (count <= SHORT) {
    return 'short';
  }
  return count === LONG ? 'long' : count === NARROW ? 'narrow' : undefined;
}

/** A year. Two letters give its last two digits. */
const year =
  (value: (given: FieldInput) => number): FieldWriter =>
  (field, given) => {
    const full = value(given);
    return digits(field.count === 2 ? full % 100 : full, field, given);
  };

/** The number of a month. */
const monthNumber = numeric(({ month }) => month);

/** Digits alone, which are no name. */
const DIGITS = /^\p{Nd}+$/u;

/**
 * The name of a month alone, with the sign that some languages write after its number, such as `1月`.
 * Nothing where the language has only a number of that length, unless the length is one letter.
 */
function monthAlone(length: NameLength, given: NamedMoment): string | undefined {
  const format = new Intl.DateTimeFormat(given.language, {
    month: length,
    timeZone: given.moment.timeZone,
  });
  const name = format.format(given.moment.at);
  return length !== 'narrow' && DIGITS.test(name) ? undefined : name;
}

/** The name of a field, as macOS has it in the language, by its place among the field's names. */
const macName = (
  { letter, count }: PatternField,
  { mac }: FieldInput,
  place: number,
): string | undefined => nameIn(mac, letter.repeat(Math.max(count, SHORT)))?.[place];

/** The name of a month in a date, as `Intl` has it. In some languages, it is not its name alone. */
function monthBeside(length: NameLength, given: NamedMoment): string | undefined {
  const name = datePart(given, { day: 'numeric', month: length }, 'month');
  return DIGITS.test(name) ? monthAlone(length, given) : name;
}

/** The name of a month or an era in a calendar that is not the language's own, as `Intl` has it. */
export function intlName({ letter, count }: PatternField, given: NamedMoment): string | undefined {
  const length = nameLength(count);
  if (length === undefined) {
    return undefined;
  }
  if (letter === 'G') {
    return datePart(given, { era: length, year: 'numeric' }, 'era');
  }
  return letter === 'L' ? monthAlone(length, given) : monthBeside(length, given);
}

/** The name of a month in the calendar of the dates: macOS's, or that of `Intl` where it has none. */
const monthName: FieldWriter = (field, given) =>
  given.hasMonths
    ? macName(field, given, given.dated.month - 1)
    : (given.datedNames?.[field.letter.repeat(field.count)]?.[given.dated.month - 1] ??
      intlName(field, given));

/** A month: its number, or its name in a date or alone. */
const month: FieldWriter = (field, given) =>
  field.count < SHORT ? monthNumber(field, given) : monthName(field, given);

/** The day of the week that a name is for, from 0 for Sunday. */
const weekdayOf = ({ wall }: FieldInput): number => new Date(utcTime(wall)).getUTCDay();

/** A name of the day of the week. */
const weekdayName: FieldWriter = ({ letter, count }, given) =>
  count <= SHORT
    ? nameIn(given.mac, letter === 'c' ? 'ccc' : 'E')![weekdayOf(given)]
    : macName({ letter: letter === 'e' ? 'E' : letter, count }, given, weekdayOf(given));

/** A day of the week: its number in the language's week, or its name. */
const localWeekday: FieldWriter = (field, given) =>
  field.count < SHORT
    ? digits(dayOfWeek(given.wall, given.mac) + 1, field, given)
    : weekdayName(field, given);

/** A quarter of the year of the language's calendar: its number, or its name. */
const quarter: FieldWriter = (field, given) => {
  const index = Math.floor((given.dated.month - 1) / MONTHS_IN_QUARTER);
  return field.count < SHORT ? digits(index + 1, field, given) : macName(field, given, index);
};

/** The name of a field with one to three letters, or with more. */
const shortest = ({ letter, count }: PatternField): string =>
  letter.repeat(count <= SHORT ? 1 : count);

/** The morning or the afternoon, such as `AM` and `PM`. */
const dayPeriod: FieldWriter = (field, given) =>
  nameIn(given.mac, shortest(field))?.[given.wall.hour < NOON ? 0 : 1];

/** The name of midnight or noon, on the hour. Nothing at any other time. */
const exactPeriod = (field: PatternField, given: FieldInput) =>
  given.isOnHour && given.wall.hour % NOON === 0
    ? nameIn(given.mac, shortest(field))?.[given.wall.hour === 0 ? 0 : 1]
    : undefined;

/** The morning or the afternoon, but for noon, which can have a name of its own. */
const dayPeriodOrNoon: FieldWriter = (field, given) =>
  exactPeriod(field, given) ?? dayPeriod({ ...field, letter: 'a' }, given);

/** A part of the day in words, such as `in the morning`. */
const wordedPeriod: FieldWriter = (field, given) => {
  const exact = exactPeriod(field, given);
  const bands = periodsIn(given.mac, shortest(field));
  return exact ?? bands?.findLast(([from]) => from <= given.wall.hour)?.[1];
};

/** The era, such as `AD`. */
const era: FieldWriter = (field, given) =>
  given.isMacCalendar
    ? nameIn(given.mac, shortest(field))?.[0]
    : (given.datedNames?.[shortest(field)]?.[0] ?? intlName(field, given));

/** A fraction of a second, with as many digits as the field has letters. */
const fraction: FieldWriter = ({ count }, { wall }) =>
  String(wall.milliseconds).padStart(SHORT, '0').padEnd(count, '0').slice(0, count);

/** The writer of each field, by its letter. */
const FIELDS: Readonly<Record<string, FieldWriter>> = {
  G: era,
  y: year(({ dated }) => dated.year),
  Y: inCalendars(
    COUNTED_YEARS,
    year((given) => weekOfYear(given).year),
  ),
  u: inCalendars(
    GREGORIAN,
    numeric((wall) => wall.year),
  ),
  // The name of the year, which the Gregorian calendar gives as its number.
  U: inCalendars(
    GREGORIAN,
    year(({ wall }) => wall.year),
  ),
  // The Gregorian year, whatever the calendar.
  r: (field, given) => digits(given.wall.year, field, given),
  Q: quarter,
  q: quarter,
  M: month,
  L: month,
  w: inYear((given) => weekOfYear(given).week),
  W: inYear(({ wall, dated, mac }) => weekOf(dated.day, dayOfWeek(wall, mac), mac)),
  d: numeric((wall) => wall.day),
  D: inYear(dayOfYear),
  F: numeric((wall) => Math.ceil(wall.day / WEEK)),
  g: (field, given) =>
    digits(
      dayNumber(given.wall.year, given.wall.month, given.wall.day) + JULIAN_EPOCH,
      field,
      given,
    ),
  E: weekdayName,
  e: localWeekday,
  c: localWeekday,
  a: dayPeriod,
  b: dayPeriodOrNoon,
  B: wordedPeriod,
  h: numeric((wall) => wall.hour % NOON || NOON),
  H: numeric((wall) => wall.hour),
  K: numeric((wall) => wall.hour % NOON),
  k: numeric((wall) => wall.hour || HOURS),
  m: numeric((wall) => wall.minute),
  s: numeric((wall) => wall.second),
  S: fraction,
  A: numeric(
    ({ hour, minute, second, milliseconds }) =>
      ((hour * 60 + minute) * 60 + second) * 1000 + milliseconds,
  ),
  z: namedZone,
  O: zone('shortOffset', 'longOffset'),
  v: zone('shortGeneric', 'longGeneric'),
  V: shortZone,
  Z: offset,
  X: ({ count }, given) => isoOffsetOrZ(count, given),
  x: ({ count }, given) => isoOffset(count, given),
};

/** The calendar of a language, as its tag or macOS gives it. */
interface LanguageCalendar {
  /** What macOS says of the language. */
  mac: MacChain;
  calendar: string;
  /** Whether macOS writes the language's own dates in the calendar. */
  isOwn: boolean;
  /** The language, with its calendar and its numbering system. */
  tag: string;
}

/** The calendar of a language, what macOS says of it, and its tag with the calendar and the digits. */
export function calendarOf(language: string): LanguageCalendar {
  const mac = macDates(language);
  const locale = new Intl.Locale(language);
  const own = firstIn(mac, 'dated') ?? firstIn(mac, 'ca')!;
  const calendar = locale.calendar ?? own;
  const numberingSystem = locale.numberingSystem ?? firstIn(mac, 'nu')!;
  // `Intl` does not read each script that a region has for its own, such as Cyrillic in `az-RU`.
  const { script } = locale.maximize();
  const isUsual = new Intl.Locale(locale.language).maximize().script === script;
  const tag = new Intl.Locale(locale, {
    calendar,
    numberingSystem,
    ...(isUsual ? {} : { script }),
  }).toString();
  return { mac, calendar, isOwn: calendar === own, tag };
}

/** Quoted text, two quotes for one, or a field: a letter as often as it repeats. */
const PATTERN_PART = /''|'(?:[^']|'')*'|([A-Za-z])\1*/g;

/** Whether the minute and the second are 0, or the pattern does not write them. */
function isOnHour(pattern: string, { minute, second }: Wall): boolean {
  const letters = new Set([...pattern.matchAll(PATTERN_PART)].map(([, letter]) => letter));
  return (minute === 0 || !letters.has('m')) && (second === 0 || !letters.has('s'));
}

/**
 * A date in a Unicode date pattern, such as `yyyy-MM-dd HH:mm`. Every field is in the calendar that
 * the language's own date styles use, such as the Buddhist one in `th-TH`.
 *
 * @param moment - The moment, and its time zone.
 * @param pattern - The pattern.
 * @param language - The language and region to write the names and the digits in.
 * @param size - The style of the language that the pattern is of, if any, whose numbers can be in
 *   digits of their own.
 * @returns The date.
 * @throws {@link UnsupportedError} For a field that the library cannot write in the language.
 */
export function formatDate(
  moment: Moment,
  pattern: string,
  language: string,
  size?: StyleSize,
): string {
  const wall = wallOf(moment, 'gregory');
  const { mac, calendar, tag } = calendarOf(language);
  const own = firstIn(mac, 'ca')!;
  const given: FieldInput = {
    moment,
    wall,
    dated: wallOf(moment, calendar),
    calendar,
    language: tag,
    mac,
    isMacCalendar: calendar === own,
    hasMonths: calendar === own || [calendar, own].every((each) => GREGORIAN_YEARS.has(each)),
    datedNames: calendar === firstIn(mac, 'dated') ? firstIn(mac, 'datedNames') : undefined,
    digits: size && digitsIn(mac, size),
    isOnHour: isOnHour(pattern, wall),
  };
  return pattern.replace(PATTERN_PART, (token) => {
    if (token.startsWith("'")) {
      return token === "''" ? "'" : token.slice(1, -1).replaceAll("''", "'");
    }
    const letter = token.charAt(0);
    const value = FIELDS[letter]?.({ letter, count: token.length }, given);
    if (value === undefined) {
      throw new UnsupportedError(`date pattern ${token}`, `Take ${token} out of the date pattern`);
    }
    return value;
  });
}
