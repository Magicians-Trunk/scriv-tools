/**
 * Writes the dates of macOS into this package, from macOS's own date formatter:
 * `node scripts/mac-dates.ts`, on a Mac. It takes about four minutes. It reads the formatter
 * through `osascript`, and changes nothing on the Mac. It writes two files:
 *
 * - `src/xml/mac-date-table.ts` - the patterns and the names of each language that macOS lists, and
 *   the patterns, the calendar and the weeks of each one in each other region.
 * - `test/fixtures/mac-dates.json` - dates that the formatter wrote, for the tests to compare with.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { intlName } from '../src/xml/date-patterns.ts';
import { chainOf, digitsIn, firstIn, listedTag, STYLE_SIZES } from '../src/xml/mac-dates.ts';
import type { MacDates, MacDateTable } from '../src/xml/mac-dates.ts';
import { datesOf, isSame, patternsOf, withoutKnown, withZones } from './language-dates.ts';
import { macLanguages, readInRegions, readLanguages } from './mac-formatter.ts';
import type { ReadInRegion } from './mac-formatter.ts';
import { asked, CALENDARS, NAME_END, NAMES, NAMES_BY_MONTH, TELLING } from './mac-questions.ts';

/** A character that a reader of the source cannot see, such as a narrow no-break space. */
const UNSEEN = /[^\P{C}]|[^\P{Z} ]/gu;

const HEX = 16;

/** The digits of an escape. */
const ESCAPE_DIGITS = 4;

/** A character as its escapes in JSON: one for each half of a pair. */
const escaped = (character: string): string =>
  character
    .split('')
    .map((unit) => `\\u${unit.charCodeAt(0).toString(HEX).padStart(ESCAPE_DIGITS, '0')}`)
    .join('');

/** A value as JSON, with each unseen character as its escape. */
const visible = (value: unknown): string => JSON.stringify(value).replaceAll(UNSEEN, escaped);

/** The samples that the tests compare with, without the telling names. */
const samplesOf = (read: ReadInRegion): string[] => read.samples.slice(0, -1);

const mac = await macLanguages();
const isInNode = (tag: string) => Intl.DateTimeFormat.supportedLocalesOf(tag).length > 0;
const languages: Record<string, MacDates> = {};
const samples: Record<string, string[]> = {};
// A language comes before the ones that fall back to it, as its name is the start of theirs.
const listed = await readLanguages(mac.languages.filter(isInNode), asked);
for (const [tag, read] of listed) {
  const own = withoutKnown(chainOf(tag, languages), withZones(tag, read));
  languages[tag] = own;
  // A region with nothing of its own writes what its language writes, which has the sample.
  if (Object.keys(own).length > 0) {
    samples[tag] = samplesOf(read);
  }
}

/** The region of a tag, if it names one. */
const regionOf = (tag: string): string | undefined => new Intl.Locale(tag).region;

/** The languages that a tag with another region falls back to. A script comes before none. */
const bases = Object.keys(languages).filter(
  (tag) =>
    regionOf(tag) === undefined &&
    listedTag(new Intl.Locale(tag).maximize().baseName.replace(/-[^-]+$/, ''), languages) === tag,
);
const regions = [
  ...new Set([...mac.regions, ...Object.keys(languages).flatMap((tag) => regionOf(tag) ?? [])]),
].toSorted();
const pairs = bases.flatMap((tag) =>
  regions.map((region) => `${tag}-${region}`).filter((pair) => !languages[pair]),
);
const inRegions = await readInRegions(pairs, asked);
/** What a region says in every language that macOS does not list with it. */
const regionDates = ({ calendar, first, min }: ReadInRegion): MacDates => ({
  dated: CALENDARS[calendar]!,
  first,
  min,
});

const byRegion: Record<string, MacDates> = {};
for (const [pair, read] of inRegions) {
  const region = regionOf(pair)!;
  const dates = regionDates(read);
  byRegion[region] ??= dates;
  if (!isSame(byRegion[region], dates)) {
    throw new Error(`${pair} has other weeks than the rest of ${region}`);
  }
}

/** What macOS has of each language that it lists. */
const readOf = new Map(listed);

/** How many of the telling names no calendar changes. */
const IN_EACH_CALENDAR = 4;

/** Whether a language has names of its own in a region. The names of another calendar are Node's. */
function hasNames(tag: string, read: ReadInRegion): boolean {
  const count = read.calendar === 'gregorian' ? TELLING.length : IN_EACH_CALENDAR;
  const [own, others] = [read, readOf.get(tag)!].map((each) =>
    each.samples.at(-1)!.split(NAME_END).slice(0, count),
  );
  return !isSame(own, others);
}

const baseOf = (pair: string): string => pair.replace(/-[^-]+$/, '');
const named = new Map(
  await readLanguages(
    inRegions.flatMap(([pair, read]) => (hasNames(baseOf(pair), read) ? [pair] : [])),
    asked,
  ),
);

/** What a pair says that its region and its language do not, but for its digits. */
function patternsInRegion(pair: string, read: ReadInRegion): MacDates {
  const above = [byRegion[regionOf(pair)!]!, ...chainOf(baseOf(pair), languages)];
  const whole = named.get(pair);
  if (whole === undefined) {
    return withoutKnown(above, patternsOf(read));
  }
  // Another calendar changes no name of a time zone.
  const { ca } = datesOf(pair, whole);
  const dates = (ca === firstIn(above, 'ca') ? withZones : datesOf)(pair, whole);
  return withoutKnown(above, { ...dates, first: undefined, min: undefined, digits: undefined });
}

const asJson = (parts: readonly MacDates[] | undefined): string | undefined =>
  parts && JSON.stringify(parts);

/** The pairs whose dates are in another calendar than the names of their language. */
const foreign = new Map(
  await readLanguages(
    inRegions.flatMap(([pair, { calendar }]) =>
      named.has(pair) || calendar === readOf.get(baseOf(pair))!.calendar ? [] : [pair],
    ),
    { ...asked, zones: [] },
  ),
);

/** The names of the months and the eras of a region's calendar that Node does not have so. */
function datedNamesOf(pair: string): Pick<MacDates, 'datedNames'> {
  const read = foreign.get(pair);
  if (read === undefined) {
    return {};
  }
  const { ca, nu } = datesOf(pair, read);
  const language = `${pair}-u-ca-${ca}-nu-${nu}`;
  const isWithin = (field: string) =>
    field.startsWith('G') || (ca !== 'buddhist' && /^[ML]/.test(field));
  const fields = [...NAMES, ...NAMES_BY_MONTH[read.calendar]!].filter(([field]) => isWithin(field));
  const datedNames = Object.fromEntries(
    fields.flatMap(([field, days]) => {
      const names = days.map((day) => {
        const moment = { at: new Date(day), timeZone: 'UTC' };
        return intlName({ letter: field[0]!, count: field.length }, { moment, language });
      });
      return isSame(names, read.names[field]) ? [] : [[field, read.names[field]!]];
    }),
  );
  return isSame(datedNames, {}) ? {} : { datedNames };
}

/** The digits of the languages whose dates have digits of their own: Tibetan, and Hawaiian months. */
const OWN_DIGITS = /[ivx\u0F20-\u0F29]/;

/**
 * What a pair says that its region and its language do not, in parts of one thing each. A date
 * whose language has digits of its own is in them in some regions, and in the plain ones in others,
 * where its pattern is the same too.
 */
function partsInRegion(pair: string, read: ReadInRegion): MacDates[] {
  const { date, ...others } = { ...patternsInRegion(pair, read), ...datedNamesOf(pair) };
  const digits = digitsIn(chainOf(baseOf(pair), languages), 'short');
  const parts: MacDates[] = Object.entries(others).map(([key, value]) => ({ [key]: value }));
  for (const [at, size] of STYLE_SIZES.entries()) {
    const pattern = digits === undefined ? date?.[size] : read.patterns[at]!;
    if (pattern !== undefined) {
      const hasOwn = digits !== undefined && OWN_DIGITS.test(read.samples[at]!);
      parts.push({ date: { [size]: pattern }, ...(hasOwn ? { digits } : {}) });
    }
  }
  return parts;
}

const own = new Map(inRegions.map(([pair, read]) => [pair, partsInRegion(pair, read)]));

/** What each region says in each language as JSON, or nothing where macOS lists the two together. */
const saidIn = new Map(
  regions.map((region) => [region, bases.map((tag) => own.get(`${tag}-${region}`)).map(asJson)]),
);

/** Whether two regions write the same in each language that macOS lists with neither. */
function writesLike(one: string, other: string): boolean {
  const theirs = saidIn.get(other)!;
  return saidIn
    .get(one)!
    .every((said, at) => said === undefined || [undefined, said].includes(theirs[at]));
}

/** The regions in groups that write the same. */
const groups: string[][] = [];
for (const region of regions) {
  const group = groups.find((each) => each.every((other) => writesLike(region, other)));
  if (group === undefined) {
    groups.push([region]);
  } else {
    group.push(region);
  }
}
const alike = Object.fromEntries(
  groups.flatMap(([first, ...others]) => others.map((region) => [region, first!])),
);

/** What each group of regions says in a language, by what it says, for each part of it. */
function regionalOf(tag: string): [regions: string, dates: MacDates][] {
  const saying = new Map<string, string[]>();
  for (const group of groups) {
    const parts = group.map((region) => own.get(`${tag}-${region}`)).find(Boolean) ?? [];
    for (const part of parts.map((each) => JSON.stringify(each))) {
      saying.set(part, [...(saying.get(part) ?? []), group[0]!]);
    }
  }
  return [...saying].map(([part, names]) => [names.join(' '), JSON.parse(part)]);
}

const table: MacDateTable = {
  languages,
  regions: byRegion,
  alike,
  regional: Object.fromEntries(bases.map((tag) => [tag, regionalOf(tag)])),
};

// Each language has a sample in the United States, and in one other region by turns.
const sampled = new Set(
  bases.flatMap((tag, at) => [`${tag}-US`, `${tag}-${regions[at % regions.length]}`]),
);
for (const [pair, read] of inRegions) {
  if (sampled.has(pair)) {
    samples[pair] = samplesOf(read);
  }
}

/** Some languages as JSON, with a line for each. */
const linesOf = (byTag: Readonly<Record<string, unknown>>): string =>
  Object.entries(byTag)
    .map(([tag, value]) => `${visible(tag)}:${visible(value)}`)
    .join(',\n');

/** The parts of the table as JSON, with a line for each language and each region. */
const tableJson = Object.entries(table)
  .map(([part, byTag]) => `"${part}":{\n${linesOf(byTag)}\n}`)
  .join(',\n');

const root = path.join(import.meta.dirname, '..');
fs.writeFileSync(
  path.join(root, 'src/xml/mac-date-table.ts'),
  `/**
 * The dates of each language as macOS writes them, as JSON. \`node scripts/mac-dates.ts\` made it
 * from the date formatter of macOS ${mac.system}. The names of time zones in it are those that
 * differ from the ones of Node ${process.versions.node}, with ICU ${process.versions.icu}. \`mac-dates.ts\` reads it.
 */
export const MAC_DATE_TABLE: string = String.raw\`{
${tableJson}
}\`;
`,
);
fs.writeFileSync(path.join(root, 'test/fixtures/mac-dates.json'), `{\n${linesOf(samples)}\n}\n`);
process.stdout.write(
  `${listed.length} languages of macOS ${mac.system}, and ${pairs.length} pairs with other regions\n`,
);
