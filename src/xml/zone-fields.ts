/** The fields of a date pattern that write the time zone: its name, or its offset from UTC. */
import { datePart, LONG, NARROW, utcTime, wallOf } from './date-fields.ts';
import type { FieldInput, FieldWriter, Moment } from './date-fields.ts';
import { zoneNamesIn } from './mac-dates.ts';
import { zoneShortNames } from './zone-short-names.ts';

type ZoneName = Intl.DateTimeFormatOptions['timeZoneName'];

/** A moment in a time zone, and the language to name the zone in. */
type ZoneInput = Pick<FieldInput, 'moment' | 'language'>;

/** The names that `Intl` gives UTC. macOS calls it Greenwich Mean Time. */
const UTC_NAMES: ReadonlySet<string> = new Set(['UTC', 'GMT', 'Etc/UTC', 'Etc/GMT']);

/** A time zone that `Intl` calls Greenwich Mean Time. */
const GREENWICH = 'Africa/Abidjan';

/** The time zones that macOS writes as an offset while their clocks are on Greenwich Mean Time. */
const OFFSET_IN_WINTER: ReadonlySet<string> = new Set([
  'Europe/Dublin',
  'Europe/Guernsey',
  'Europe/Isle_of_Man',
  'Europe/Jersey',
  'Europe/London',
]);

/**
 * What `Intl` calls the time zone of a computer whose `TZ` is empty, and of one whose `TZ` is `GMT`.
 * No formatter takes the first, and the second names no zone.
 */
const NAMELESS: ReadonlySet<string> = new Set(['Etc/Unknown', '+00:00']);

/**
 * The full name of the time zone of a moment, such as `America/New_York`. `Intl` has none for some
 * computers, such as one whose `TZ` is empty, `GMT` or `UTC0`. There the zone is UTC where the clock is
 * on UTC, and else its offset.
 */
function fullZone({ moment }: ZoneInput): string {
  const { timeZone }: { timeZone?: string } = new Intl.DateTimeFormat('en', {
    timeZone: moment.timeZone,
  }).resolvedOptions();
  if (timeZone !== undefined && !NAMELESS.has(timeZone)) {
    return timeZone;
  }
  const { sign, hours, minutes } = offsetOf(moment);
  return offsetMinutes(moment) === 0 ? 'UTC' : `${sign}${hours}:${minutes}`;
}

/** The time zones that macOS names as a clock in Chile in its summer, all through the year. */
const CHILE_IN_SUMMER: ReadonlySet<string> = new Set(['America/Coyhaique', 'America/Punta_Arenas']);

/** A moment of the summer in Chile. */
const CHILEAN_SUMMER = {
  at: new Date('2026-01-15T12:00:00Z'),
  timeZone: 'America/Santiago',
};

/** The full name of a moment's time zone, with one that `Intl` calls as macOS does for UTC. */
function namingZone(given: ZoneInput): string {
  const zone = fullZone(given);
  return UTC_NAMES.has(zone) ? GREENWICH : zone;
}

/**
 * The name of a time zone at a moment, in a form that `Intl` writes. No calendar changes it, and the
 * parts of a date in another calendar stop Node in some languages, such as Burmese.
 */
function nameOf(
  { moment: { at }, language }: ZoneInput,
  timeZone: string,
  timeZoneName: ZoneName,
): string {
  const named = new Intl.Locale(language, { calendar: 'gregory' }).toString();
  return datePart({ moment: { at, timeZone }, language: named }, { timeZoneName }, 'timeZoneName');
}

/** The name of the time zone, in a form that `Intl` writes. */
const zoneName = (given: ZoneInput, form: ZoneName): string =>
  nameOf(given, namingZone(given), form);

/**
 * The short or the long name of a time zone, by the rules of macOS for the zones that it names in
 * a way of its own in every language. The names that it has in some languages come after this.
 */
export function ruledZoneName(given: ZoneInput, zone: string, form: 'short' | 'long'): string {
  if (form === 'long' && CHILE_IN_SUMMER.has(zone)) {
    return nameOf({ ...given, moment: CHILEAN_SUMMER }, CHILEAN_SUMMER.timeZone, form);
  }
  const isOffset = OFFSET_IN_WINTER.has(zone) && offsetMinutes(given.moment) === 0;
  return nameOf(given, zone, isOffset ? `${form}Offset` : form);
}

/** A day of January and one of July, whose names a time zone has in macOS's table. */
export const SEASONS: readonly Date[] = [
  new Date('2026-01-15T12:00:00Z'),
  new Date('2026-07-15T12:00:00Z'),
];

/** The forms of a name of a time zone in each season: short and long. */
const FORMS = 2;

/**
 * The place of a name of a time zone among those that macOS has of it: the season whose offset from
 * UTC the moment has. An offset that the zone has in neither one has a place past the last name.
 */
function namePlace({ at }: Moment, timeZone: string, isLong: boolean): number {
  const minutes = offsetMinutes({ at, timeZone });
  const season = SEASONS.findIndex((day) => offsetMinutes({ at: day, timeZone }) === minutes);
  return (season < 0 ? SEASONS.length : season) * FORMS + Number(isLong);
}

/** `z` to `zzz` for the short name of the time zone, and `zzzz` for its long one. */
export const namedZone: FieldWriter = ({ count }, given) => {
  if (count > LONG) {
    return undefined;
  }
  const zone = namingZone(given);
  const isLong = count === LONG;
  return (
    zoneNamesIn(given.mac, zone)?.[namePlace(given.moment, zone, isLong)] ??
    ruledZoneName(given, zone, isLong ? 'long' : 'short')
  );
};

/** A writer of a time zone's name: short for one to three letters, and long for four. */
export const zone =
  (short: ZoneName, long: ZoneName): FieldWriter =>
  ({ count }, given) =>
    count <= LONG ? zoneName(given, count === LONG ? long : short) : undefined;

/** The short name that Unicode gives a time zone of no known name. */
const UNKNOWN_ZONE = 'unk';

/** The short names of the time zones, once a date has written one. */
let shortNames: ReturnType<typeof zoneShortNames> | undefined;

/** The short name of the time zone in Unicode's list, such as `usnyc`, with one letter. */
export const shortZone: FieldWriter = ({ count }, given) => {
  if (count > 1) {
    return undefined;
  }
  shortNames ??= zoneShortNames();
  return shortNames[fullZone(given)] ?? UNKNOWN_ZONE;
};

/** A number in two digits. */
const two = (value: number): string => String(value).padStart(2, '0');

/** The offset of a moment from UTC in its time zone, in minutes. */
const offsetMinutes = (moment: Moment): number =>
  Math.round((utcTime(wallOf(moment, 'gregory')) - moment.at.getTime()) / (60 * 1000));

/** The offset from UTC: its sign, its hours and its minutes, in two digits each. */
function offsetOf(moment: Moment) {
  const minutes = offsetMinutes(moment);
  const size = Math.abs(minutes);
  return {
    sign: minutes < 0 ? '-' : '+',
    hours: two(Math.floor(size / 60)),
    minutes: two(size % 60),
  };
}

/** An ISO 8601 offset by its count of letters: `-04`, `-0400` or `-04:00`. */
export function isoOffset(count: number, given: FieldInput): string | undefined {
  const { sign, hours, minutes } = offsetOf(given.moment);
  if (count === 1) {
    return `${sign}${hours}${minutes === '00' ? '' : minutes}`;
  }
  if (count > NARROW) {
    return undefined;
  }
  return `${sign}${hours}${count % 2 === 1 ? ':' : ''}${minutes}`;
}

/** An ISO 8601 offset, where UTC itself is `Z`. */
export function isoOffsetOrZ(count: number, given: FieldInput): string | undefined {
  const { hours, minutes } = offsetOf(given.moment);
  return hours === '00' && minutes === '00' && count <= NARROW ? 'Z' : isoOffset(count, given);
}

/** An offset as `Z` writes it: `-0400`, `GMT-04:00` with four letters, and `-04:00` with five. */
export const offset: FieldWriter = ({ count }, given) => {
  if (count === LONG) {
    return zoneName(given, 'longOffset');
  }
  return count === NARROW
    ? isoOffsetOrZ(NARROW, given)
    : isoOffset(count > NARROW ? count : 2, given);
};
