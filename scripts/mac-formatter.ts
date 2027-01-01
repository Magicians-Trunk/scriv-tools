/** What macOS's own date formatter writes, read through the JavaScript of `osascript`. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/** The style of a date and of a time, as macOS numbers them, from 0 for none. */
export type MacStyle = [date: number, time: number];

/** A pattern, and the moments to write in it, in milliseconds. */
type Written = [pattern: string, moments: number[]];

/** What to read of each language. */
export interface Asked {
  names: Written[];
  /** The names that depend on the calendar of the language, by its name in macOS. */
  namesByCalendar: Record<string, Written[]>;
  /** The numbers to compare with those of a date in a style. */
  numbersByCalendar: Record<string, Written[]>;
  periods: Written[];
  /** A midnight, whose hour is a zero. */
  midnight: number;
  styles: MacStyle[];
  /** The moment of the samples: one in each style, and one in each pattern. */
  sample: number;
  samplePatterns: string[];
  zones: string[];
  zonePattern: string;
  /** The moments that each time zone has its name written at. */
  seasons: number[];
}

/** What macOS has of a language. */
export interface Read {
  calendar: string;
  /** The first day of the week, from 1 for Sunday. */
  first: number;
  /** How many days the first week of a year has at the least. */
  min: number;
  names: Record<string, string[]>;
  /** The numbers of a date in a style that differ from those of a pattern, by the field. */
  styleNumbers: Record<string, string[]>;
  periods: string[][];
  midnight: string;
  /** The date pattern of each style. */
  patterns: string[];
  samples: string[];
  /** What it writes for each time zone in each season. */
  zones: string[][];
}

/** What to read of each language in a region that macOS does not list with it. */
export type AskedInRegion = Pick<Asked, 'styles' | 'sample' | 'samplePatterns'>;

/** What macOS has of a language in such a region. */
export type ReadInRegion = Pick<Read, 'calendar' | 'first' | 'min' | 'patterns' | 'samples'>;

/** What macOS has: its version, the languages that it lists, and the regions of the world. */
export interface MacLanguages {
  system: string;
  languages: string[];
  regions: string[];
}

/** The parts of macOS's Foundation that this file calls. */
interface MacFormatter {
  locale: unknown;
  timeZone: unknown;
  dateFormat: unknown;
  dateStyle: number;
  timeStyle: number;
  stringFromDate(date: unknown): unknown;
}
interface MacCalendar {
  calendarIdentifier: unknown;
  firstWeekday: unknown;
  minimumDaysInFirstWeek: unknown;
}
declare const ObjC: {
  import(name: string): void;
  unwrap(value: unknown): string;
  deepUnwrap(value: unknown): string[];
};
declare const $: {
  NSDateFormatter: { alloc: { init: MacFormatter } };
  NSLocale: {
    availableLocaleIdentifiers: unknown;
    ISOCountryCodes: unknown;
    alloc: {
      initWithLocaleIdentifier(id: string): { objectForKey(key: unknown): MacCalendar };
    };
  };
  NSLocaleCalendar: unknown;
  NSDate: { dateWithTimeIntervalSince1970(seconds: number): unknown };
  NSTimeZone: { timeZoneWithName(name: string): unknown };
  NSProcessInfo: { processInfo: { operatingSystemVersionString: unknown } };
};

// The functions from here to `listLanguages` run inside `osascript`, which gets their source. They
// use nothing else of this file.

/** A new formatter of a language. An old one keeps the digits of the last style that it had. */
function formatterOf(id: string): MacFormatter {
  const formatter = $.NSDateFormatter.alloc.init;
  formatter.locale = $.NSLocale.alloc.initWithLocaleIdentifier(id);
  formatter.timeZone = $.NSTimeZone.timeZoneWithName('GMT');
  return formatter;
}

function writeAt(formatter: MacFormatter, moment: number): string {
  const milliseconds = 1000;
  const date = $.NSDate.dateWithTimeIntervalSince1970(moment / milliseconds);
  return ObjC.unwrap(formatter.stringFromDate(date));
}

function writeAll(formatter: MacFormatter, [pattern, moments]: Written): string[] {
  formatter.dateFormat = pattern;
  return moments.map((moment) => writeAt(formatter, moment));
}

function setStyle(formatter: MacFormatter, [date, time]: MacStyle): void {
  formatter.dateStyle = date;
  formatter.timeStyle = time;
}

/** The numbers that a date in a style writes otherwise than a pattern does. */
function styleNumbersOf(id: string, numbers: Written[], style: MacStyle): Record<string, string[]> {
  const plain = formatterOf(id);
  const styled = formatterOf(id);
  setStyle(styled, style);
  return Object.fromEntries(
    numbers
      .map((written) => [written[0], writeAll(styled, written), writeAll(plain, written)] as const)
      .filter(([, own, others]) => own.join() !== others.join())
      .map(([field, own]) => [field, own]),
  );
}

function readInRegion(id: string, asked: AskedInRegion): ReadInRegion {
  const locale = $.NSLocale.alloc.initWithLocaleIdentifier(id);
  const own = locale.objectForKey($.NSLocaleCalendar);
  const styled = formatterOf(id);
  const inStyles = asked.styles.map((style) => {
    setStyle(styled, style);
    return [ObjC.unwrap(styled.dateFormat), writeAt(styled, asked.sample)] as const;
  });
  const plain = formatterOf(id);
  const last = asked.samplePatterns.flatMap((each) => writeAll(plain, [each, [asked.sample]]));
  return {
    calendar: ObjC.unwrap(own.calendarIdentifier),
    first: Number(own.firstWeekday),
    min: Number(own.minimumDaysInFirstWeek),
    patterns: inStyles.map(([pattern]) => pattern),
    samples: [...inStyles.map(([, sample]) => sample), ...last],
  };
}

function readLanguage(id: string, asked: Asked): Read {
  const formatter = formatterOf(id);
  const inRegion = readInRegion(id, asked);
  const { calendar } = inRegion;
  const zones = asked.zones.map((name) => $.NSTimeZone.timeZoneWithName(name));
  const names = [...asked.names, ...asked.namesByCalendar[calendar]!];
  const written = names.map((each) => [each[0], writeAll(formatter, each)]);
  const periods = asked.periods.map((each) => writeAll(formatter, each));
  const midnight = writeAll(formatter, ['H', [asked.midnight]]).join();
  formatter.dateFormat = asked.zonePattern;
  const zoneNames = zones.map((zone) => {
    formatter.timeZone = zone;
    return asked.seasons.map((moment) => writeAt(formatter, moment));
  });
  return {
    ...inRegion,
    names: Object.fromEntries(written),
    styleNumbers: styleNumbersOf(id, asked.numbersByCalendar[calendar]!, asked.styles[0]!),
    periods,
    midnight,
    zones: zoneNames,
  };
}

function listLanguages(): MacLanguages {
  return {
    system: ObjC.unwrap($.NSProcessInfo.processInfo.operatingSystemVersionString),
    languages: ObjC.deepUnwrap($.NSLocale.availableLocaleIdentifiers)
      .toSorted()
      .map((id) => id.replaceAll('_', '-')),
    regions: ObjC.deepUnwrap($.NSLocale.ISOCountryCodes),
  };
}

/** The functions that run inside `osascript`. */
const INSIDE = [
  formatterOf,
  writeAt,
  writeAll,
  setStyle,
  styleNumbersOf,
  readInRegion,
  readLanguage,
  listLanguages,
];

/** How many `osascript`s run at the same time. */
const AT_ONCE = 4;

/** The value of an expression that `osascript` works out. It needs a Mac, and changes nothing on it. */
async function inMac<Value>(expression: string): Promise<Value> {
  const source = `${INSIDE.join('\n')}\nObjC.import('Foundation');\nJSON.stringify(${expression})`;
  const run = promisify(execFile)('osascript', ['-l', 'JavaScript', '-'], { maxBuffer: Infinity });
  run.child.stdin!.end(source);
  return JSON.parse((await run).stdout);
}

/** What a reader has of each language, in the order of the tags. */
async function readEach<Asks, Value>(
  reader: (id: string, asked: Asks) => Value,
  tags: readonly string[],
  asked: Asks,
): Promise<[tag: string, read: Value][]> {
  const size = Math.ceil(tags.length / AT_ONCE);
  const parts = await Promise.all(
    Array.from({ length: AT_ONCE }, (_, part) => {
      const ids = tags.slice(part * size, (part + 1) * size).map((tag) => tag.replaceAll('-', '_'));
      return inMac<Value[]>(
        `${JSON.stringify(ids)}.map((id) => ${reader.name}(id, ${JSON.stringify(asked)}))`,
      );
    }),
  );
  return parts.flat().map((read, at) => [tags[at]!, read]);
}

/** What macOS has: its version, its languages and its regions. */
export const macLanguages = (): Promise<MacLanguages> => inMac(`${listLanguages.name}()`);

/** All that macOS has of some languages. */
export const readLanguages = (tags: readonly string[], asked: Asked) =>
  readEach(readLanguage, tags, asked);

/** What macOS has of some languages in regions that it does not list with them. */
export const readInRegions = (tags: readonly string[], asked: AskedInRegion) =>
  readEach(readInRegion, tags, asked);
