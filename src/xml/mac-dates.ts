/** The dates of each language as macOS writes them: their patterns, their names and their weeks. */
import { MAC_DATE_TABLE } from './mac-date-table.ts';

/** The hours of a day that share a name, by the first of them. */
export type Band = [from: number, name: string];

/** A size of a style of dates or times. */
export type StyleSize = 'short' | 'medium' | 'long' | 'full';

/** Each size of a style, in the order of a list of patterns. */
export const STYLE_SIZES = ['short', 'medium', 'long', 'full'] as const satisfies StyleSize[];

/**
 * What macOS says of the dates of a language. What is not here is what its language without the
 * region or the script says.
 */
export interface MacDates {
  /** The calendar that the names are of, such as `gregory` or `persian`. */
  ca?: string;
  /** The calendar of the dates in a region, whatever that of the names is. */
  dated?: string;
  /** The numbering system, such as `latn` or `deva`. */
  nu?: string;
  /** The first day of the week, from 1 for Sunday. */
  first?: number;
  /** How many days of a year its first week has at the least. */
  min?: number;
  /** The date pattern of each style. */
  date?: Partial<Record<StyleSize, string>>;
  /** The pattern of a time in each style. */
  time?: string[];
  /** Where a date in each style, `{1}`, and a short time, `{0}`, stand beside each other. */
  join?: string[];
  /**
   * How the date patterns here write a number that another pattern writes in the language's own
   * digits, by the field, such as `y`: the numbering system, or each number from 1.
   */
  digits?: Readonly<Record<string, string | string[]>>;
  /** The names that a field of a pattern chooses from, by the field, such as `MMMM`. */
  names?: Readonly<Record<string, string[]>>;
  /**
   * The names of the months and the eras of the calendar `dated`, by the field, where that is not
   * the calendar of `names`, and Node's `Intl` has others.
   */
  datedNames?: Readonly<Record<string, string[]>>;
  /** The names of the parts of a day, by the field, such as `BBBB`. */
  periods?: Readonly<Record<string, Band[]>>;
  /** The names of time zones that differ from those of Node's `Intl`. */
  zones?: ZoneNames[];
}

/**
 * Some time zones, with a space between them, and their names: the short and the long one in
 * January, then those in July. None for a name that macOS writes as Node's `Intl` does.
 */
export type ZoneNames = [zones: string, names: readonly (string | null)[]];

/** The dates of a language, and of each language that it falls back to. */
export type MacChain = readonly MacDates[];

/** Each field that has the names of another one, where a language gives it none of its own. */
export const SAME_NAMES: ReadonlyMap<string, string> = new Map(
  Object.entries({
    LLL: 'MMM',
    LLLL: 'MMMM',
    LLLLL: 'MMMMM',
    ccc: 'E',
    cccc: 'EEEE',
    ccccc: 'EEEEE',
    cccccc: 'EEEEEE',
    qqq: 'QQQ',
    qqqq: 'QQQQ',
    qqqqq: 'QQQQQ',
    aaaa: 'a',
    bbbb: 'b',
    BBBB: 'B',
  }),
);

/** The names of a field in a language, or nothing for a field that has none. */
export function nameIn(chain: MacChain, field: string): readonly string[] | undefined {
  const own = chain.find(({ names }) => names?.[field])?.names?.[field];
  const same = SAME_NAMES.get(field);
  return own ?? (same === undefined ? undefined : nameIn(chain, same));
}

/** The parts of a day that a field names in a language, or nothing for a field that has none. */
export function periodsIn(chain: MacChain, field: string): readonly Band[] | undefined {
  const own = chain.find(({ periods }) => periods?.[field])?.periods?.[field];
  const same = SAME_NAMES.get(field);
  return own ?? (same === undefined ? undefined : periodsIn(chain, same));
}

/** The names of a time zone in a language that macOS does not write as Node's `Intl` does. */
export const zoneNamesIn = (chain: MacChain, zone: string): ZoneNames[1] | undefined =>
  firstIn(chain, 'zones')?.find(([zones]) => zones.split(' ').includes(zone))?.[1];

/** What a language says first, before the languages that it falls back to. */
export const firstIn = <Key extends keyof MacDates>(
  chain: MacChain,
  key: Key,
): MacDates[Key] | undefined => chain.find((dates) => dates[key] !== undefined)?.[key];

/** The pattern of a date in a style, in a language. */
const dateIn = (chain: MacChain, size: StyleSize): string =>
  chain.find(({ date }) => date?.[size])!.date![size]!;

/** How a date in a style writes its numbers: as the place that has the pattern of the style says. */
export const digitsIn = (chain: MacChain, size: StyleSize): MacDates['digits'] =>
  chain.find(({ date }) => date?.[size])?.digits;

/** The pattern of a date in a style, of a time in a style, or of a date with a short time. */
export function patternIn(chain: MacChain, date?: StyleSize, time?: StyleSize): string {
  const times = firstIn(chain, 'time')!;
  if (date === undefined) {
    return times[STYLE_SIZES.indexOf(time!)]!;
  }
  if (time === undefined) {
    return dateIn(chain, date);
  }
  const join = firstIn(chain, 'join')![STYLE_SIZES.indexOf(date)]!;
  return join.replace('{1}', dateIn(chain, date)).replace('{0}', times[STYLE_SIZES.indexOf(time)]!);
}

/** A tag, and each one that it falls back to: for `zh-Hant-HK`, also `zh-Hant` and `zh`. */
function fallbacks(tag: string): string[] {
  const parts = tag.split('-');
  return parts.map((_, dropped) => parts.slice(0, parts.length - dropped).join('-'));
}

/** The first of a tag and those that it falls back to that a table has. */
export const listedTag = (
  tag: string,
  table: Readonly<Record<string, MacDates>>,
): string | undefined => fallbacks(tag).find((each) => table[each]);

/** The dates of a language in a table, before those of each language that it falls back to. */
export const chainOf = (tag: string, table: Readonly<Record<string, MacDates>>): MacDates[] =>
  fallbacks(tag)
    .map((each) => table[each])
    .filter((dates) => dates !== undefined);

/** What macOS says of its dates in each language, and in each region that a language has no dates of its own for. */
export interface MacDateTable {
  /** The dates of each language that macOS lists, some with a region. */
  languages: Readonly<Record<string, MacDates>>;
  /** What a region says in each other language: its calendar and its weeks. */
  regions: Readonly<Record<string, MacDates>>;
  /** The region that each other region writes its dates like. */
  alike: Readonly<Record<string, string>>;
  /** What some regions, with a space between them, say in a language, by the language. */
  regional: Readonly<Record<string, readonly [regions: string, dates: MacDates][]>>;
}

/** The language of the names where macOS has none in a language. */
const FALLBACK = 'en';

let read: MacDateTable | undefined;

/** The dates of each language, which the first date reads. */
function readTable(): MacDateTable {
  const table: MacDateTable = read ?? JSON.parse(MAC_DATE_TABLE);
  read = table;
  return table;
}

/** The dates of a language, in the script that it is written in where the tag names none. */
function chainIn(language: string): MacChain {
  const { languages, regions, alike, regional } = readTable();
  const { baseName, region } = new Intl.Locale(language);
  const whole = new Intl.Locale(baseName).maximize().baseName;
  const tag = listedTag(languages[baseName] ? baseName : whole, languages);
  if (tag === undefined) {
    return [];
  }
  const chain = chainOf(tag, languages);
  if (region === undefined || new Intl.Locale(tag).region !== undefined) {
    return chain;
  }
  const own = regional[tag]!.filter(([names]) =>
    names.split(' ').includes(alike[region] ?? region),
  );
  return [...own.map(([, dates]) => dates), regions[region] ?? {}, ...chain];
}

/** Whether macOS has dates in a language. */
export const hasMacDates = (language: string): boolean => chainIn(language).length > 0;

/** What macOS says of the dates of a language, or of those of English where it has none in it. */
export function macDates(language: string): MacChain {
  const chain = chainIn(language);
  return chain.length > 0 ? chain : chainIn(FALLBACK);
}
