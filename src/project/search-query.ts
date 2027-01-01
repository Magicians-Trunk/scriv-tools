/**
 * A search's words, ready to look for: how a project search compares text, where its words match,
 * and how a term finds a checkbox or a date.
 */
import { literalPattern } from '../compile/literal-pattern.ts';
import { readIcuPattern } from '../compile/icu-pattern.ts';
import type { IcuPattern } from '../compile/icu-pattern-types.ts';
import { unreadPart } from '../compile/icu-cursor.ts';
import { regExpsOf } from '../compile/regexps-of.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { stampTime } from '../xml/dates.ts';
import { isDateTerm, matchesDateTerm } from './date-terms.ts';
import type { SearchSettings } from './scrivx.ts';
import { lookInOf } from './search-settings.ts';
import type { LookIn } from './search-settings.ts';

/** A value a search finds by what it means, not only by its text: a checkbox, or a date. */
export type SearchedValue =
  | {
      /** Whether the checkbox is ticked. */
      checked: boolean;
    }
  | {
      /** The date. */
      when: Date;
    };

/**
 * The words that find a ticked checkbox, and one not ticked, to match L&L manual 11.1.2, Search In.
 */
const TICKED_WORDS = ['yes', 'true', '1'];
const UNTICKED_WORDS = ['no', 'false', '0'];

/** Where words matched in a text: each stretch's start and end, in order, no two that overlap. */
export type MatchRanges = [from: number, to: number][];

/** A search's words, ready to look for: what must be there, and what must not. */
export interface SearchQuery {
  /** Whether it finds everything, as a lone `*` does. */
  everything: boolean;
  /** How many terms it looks for. */
  terms: number;
  /** How many terms it must not find. */
  nots: number;
  /** How many times it asks for the date of an item. */
  dates: number;
  /** Whether an item came into being and changed when the search asks. */
  dated(item: Pick<BinderItem, 'created' | 'modified'>): boolean;
  /** Whether a text holds what it looks for: once for each of its terms, by their order. */
  found(text: string): boolean[];
  /** Whether a text holds any of what it must not. */
  excluded(text: string): boolean;
  /** Where in a text what it looks for matched. */
  ranges(text: string): MatchRanges;
  /** How many matches a text holds: two that touch count as two, as a replace makes them. */
  count(text: string): number;
  /** Whether a checkbox or a date holds what it looks for: once for each of its terms. */
  foundValue(value: SearchedValue): boolean[];
  /** Whether a checkbox or a date holds any of what it must not. */
  excludedValue(value: SearchedValue): boolean;
}

/** The curly single quotes. A search takes one for the straight one, as Scrivener's does. */
const CURLY_SINGLE = /[‘’]/g;

/**
 * A text as a search compares it. Each character keeps its length, so that a match's place in it
 * is its place in the text. A curly single quote is a straight one. The text is in lower case unless
 * the search matches case, and has no accents when the search ignores them.
 *
 * @param text - The text.
 * @param settings - Whether the search matches case, and whether it ignores accents.
 * @returns The text compared.
 */
export function foldSearchText(
  text: string,
  { caseSensitive, ignoreDiacritics }: Pick<SearchSettings, 'caseSensitive' | 'ignoreDiacritics'>,
): string {
  let folded = '';
  for (const character of text.replaceAll(CURLY_SINGLE, "'")) {
    let made = ignoreDiacritics ? character.normalize('NFD').replaceAll(/\p{M}/gu, '') : character;
    if (!caseSensitive) {
      made = made.toLowerCase();
    }
    folded += made.length === character.length ? made : character;
  }
  return folded;
}

/** A letter, digit or underscore, which a whole word does not run on into, and its accents. */
const WORD = String.raw`[\p{L}\p{N}_]`;
const ACCENTS = String.raw`\p{M}*`;

/**
 * What goes on each side of a pattern so that it matches only as whole words. An accent after the
 * match belongs to its last letter, so the match is then no whole word.
 */
export const WHOLE_WORD = {
  open: `(?<!${WORD}${ACCENTS})(?:`,
  close: String.raw`)(?!${WORD}|\p{M})`,
} as const;

/** What goes after the match where the search ignores accents, so that one after it ends no word. */
const CLOSE_PAST_ACCENTS = `)(?!${ACCENTS}${WORD})`;

/**
 * A pattern that matches only as whole words, as Whole Word on a search, a replace and a compile
 * replacement takes them: with no letter, digit or underscore just before or after the match.
 *
 * @param source - The pattern's source.
 * @returns The source with the bounds on each side, for a pattern with the `u` or `v` flag.
 */
export const wholeWordSource = (source: string): string =>
  `${WHOLE_WORD.open}${source}${WHOLE_WORD.close}`;

/**
 * A phrase of a search that is not a pattern, as a pattern. The search compares the text in its
 * own case, so a search that ignores case matches by full case folding, as Scrivener's does.
 *
 * @param phrase - The phrase, as the search compares the text.
 * @param settings - Whether the search matches letter case, and whether it ignores accents.
 * @param whole - Whether it matches only as whole words, by `wholeWordSource`.
 * @returns The pattern, global and sticky, which `placesOf` moves along the text.
 */
export function phrasePattern(
  phrase: string,
  { caseSensitive, ignoreDiacritics }: Pick<SearchSettings, 'caseSensitive' | 'ignoreDiacritics'>,
  whole: boolean,
): RegExp {
  const { source, flags } = literalPattern(phrase, !caseSensitive);
  const close = ignoreDiacritics ? CLOSE_PAST_ACCENTS : WHOLE_WORD.close;
  return new RegExp(whole ? `${WHOLE_WORD.open}${source}${close}` : source, `gy${flags}`);
}

/**
 * Every place a phrase is in a text, no two that overlap.
 *
 * @param text - The text, as the search compares it.
 * @param phrase - The phrase, from `phrasePattern`.
 * @returns Each place, in order.
 */
export function placesOf(text: string, phrase: RegExp): MatchRanges {
  const places: MatchRanges = [];
  for (let at = 0; at < text.length; at += 1) {
    phrase.lastIndex = at;
    // A place inside a surrogate pair moves back to the pair's start, so a match counts only here.
    const end = phrase.exec(text)?.index === at ? phrase.lastIndex : at;
    if (end === at) {
      continue;
    }
    places.push([at, end]);
    at = end - 1;
  }
  return places;
}

/** Stretches in order, those that overlap made one, and those that touch too unless `apart`. */
function merged(ranges: MatchRanges, apart = false): MatchRanges {
  const sorted = ranges.toSorted(([a], [b]) => a - b);
  const made: MatchRanges = [];
  for (const [from, to] of sorted) {
    const last = made.at(-1);
    if (last && (apart ? from < last[1] : from <= last[1])) {
      last[1] = Math.max(last[1], to);
    } else {
      made.push([from, to]);
    }
  }
  return made;
}

/** A term of a search that finds items by their dates, such as `mdate:0d`. */
export interface DateTerm {
  /** Which date of an item it goes by. */
  by: 'created' | 'modified';
  /** The term of the date search syntax after the colon. */
  term: string;
}

/** A word that finds items by the date that they changed, or came into being. */
const DATE_WORD = /^(?<by>[mc])date:(?<term>.+)$/i;

/** The term that a word finds items by their dates with, or nothing for any other word. */
function dateTermOf(word: string): DateTerm | undefined {
  const { by, term } = DATE_WORD.exec(word)?.groups ?? {};
  return term !== undefined && isDateTerm(term)
    ? { by: by!.toLowerCase() === 'm' ? 'modified' : 'created', term }
    : undefined;
}

/** A word or a phrase in double quotes, a hyphen before it for one that must not be there. */
const TERM = /(?<not>-?)(?:"(?<phrase>[^"]*)"?|(?<word>\S+))/gu;

/** What a search asks for, in its parts. */
export interface SearchTerms {
  /** The words and phrases to find. */
  wanted: string[];
  /** The words and phrases that must not be there. */
  unwanted: string[];
  /** What it asks of the dates of an item. */
  dates: DateTerm[];
}

/** A search's words: those to find, and those that must not be there. */
function termsOf(search: string): SearchTerms {
  const wanted: string[] = [];
  const unwanted: string[] = [];
  const dates: DateTerm[] = [];
  for (const { groups } of search.matchAll(TERM)) {
    const { not, phrase, word } = groups!;
    const term = phrase ?? word!;
    if (term === '') {
      continue;
    }
    const date = not === '' && word !== undefined ? dateTermOf(word) : undefined;
    if (date === undefined) {
      (not === '-' ? unwanted : wanted).push(term);
    } else {
      dates.push(date);
    }
  }
  return { wanted, unwanted, dates };
}

/**
 * The words and phrases of a search, those that it wants and those that it must not find, and what
 * it asks of the dates of an item. A regular expression has none. Only Any Word and All Words ask for
 * dates.
 */
export function searchTerms({ operator, search }: SearchSettings): SearchTerms {
  if (operator === 'Any' || operator === 'All') {
    return termsOf(search);
  }
  return { wanted: search === '' || operator === 'RegEx' ? [] : [search], unwanted: [], dates: [] };
}

/**
 * What a search asks for that no sample of Scrivener shows, or nothing: words and a date in one Any
 * Word search, and Find Duplicates with Title in Look in. It never guesses what Scrivener finds.
 *
 * @param settings - The search.
 * @param lookIn - What it looks in. What its settings say by default.
 */
export function unprovenIn(
  settings: SearchSettings,
  { parts }: Pick<LookIn, 'parts'> = lookInOf(settings),
): string | undefined {
  const { wanted, unwanted, dates } = searchTerms(settings);
  if (settings.operator === 'Any' && dates.length > 0 && wanted.length + unwanted.length > 0) {
    return 'words and a date in one Any Word search. No sample shows which documents Scrivener finds. All Words takes both';
  }
  if (settings.findDuplicates && (parts === 'All' || parts.includes('Title'))) {
    return 'Find Duplicates with Title in Look in. No sample shows which documents Scrivener finds. Look in Text alone finds the documents with the same text';
  }
  return undefined;
}

/** A regular expression search's pattern, as JavaScript matches it. */
export interface SearchPattern {
  /** Every match of the pattern in a text. */
  matchesIn: (text: string) => RegExpExecArray[];
  /** The search's groups, as the pattern has them. */
  pattern: Pick<IcuPattern, 'groups' | 'names' | 'lost'>;
}

/**
 * The pattern of a regular expression search. The search reads it in ICU's syntax, as Scrivener
 * does, so it matches the same text as a compile's replacement (ICU User Guide, Regular
 * Expressions).
 *
 * @param search - What the person types.
 * @param caseSensitive - Whether it matches letter case.
 * @param more - Any more flags, such as `d` for where each group matched.
 * @returns The pattern, and its groups.
 * @throws {@link EditError} When it does not read as a pattern, or holds a part that JavaScript
 *   cannot match as ICU does. The error names that part. Its matches in a text throw one too,
 *   where the pattern finds word boundaries that the text does not tell apart.
 */
export function patternOf(search: string, caseSensitive: boolean, more = ''): SearchPattern {
  const read = unlessUnreadable(() => readIcuPattern(search, !caseSensitive));
  const regExpFor = regExpsOf({ ...read, flags: `${read.flags}${more}` });
  return {
    matchesIn: (text) => [...text.matchAll(unlessUnreadable(() => regExpFor(text)))],
    pattern: read,
  };
}

/** What `read` gives, or an {@link EditError} that names the part of the pattern it stops on. */
function unlessUnreadable<Read>(read: () => Read): Read {
  try {
    return read();
  } catch (failed) {
    throw new EditError(`The regular expression does not read: ${unreadPart(failed)}.`);
  }
}

/** A regular expression search: every match it makes, none empty. */
function regexQuery(settings: SearchSettings): SearchQuery {
  const { matchesIn } = patternOf(settings.search, settings.caseSensitive);
  // The case is the pattern's to match, so the search compares the text in its own case.
  const fold = (text: string) => foldSearchText(text, { ...settings, caseSensitive: true });
  const ranges = (text: string): MatchRanges =>
    matchesIn(fold(text)).flatMap((match) =>
      match[0] === '' ? [] : [[match.index, match.index + match[0].length]],
    );
  return {
    everything: false,
    terms: 1,
    nots: 0,
    dates: 0,
    dated: () => true,
    found: (text) => [ranges(text).length > 0],
    excluded: () => false,
    ranges,
    count: (text) => ranges(text).length,
    foundValue: () => [false],
    excludedValue: () => false,
  };
}

/**
 * Whether a term finds a checkbox or a date: a checkbox by its words, and a date by Scrivener's
 * date search syntax.
 */
function termFinds(term: string, value: SearchedValue, now: Date): boolean {
  if ('when' in value) {
    return matchesDateTerm(term, value.when, now);
  }
  return (value.checked ? TICKED_WORDS : UNTICKED_WORDS).includes(term.toLowerCase());
}

/**
 * A search's words, ready to look for, by its settings: its operator, and whether it matches case
 * and accents. Any Word and All Words take each word and each phrase in double quotes, with a
 * hyphen before one that the search must not find. Exact Phrase and Whole Word take what the person
 * types as one phrase, and Whole Word takes it only as whole words. RegEx takes it as a pattern.
 * Each term but a pattern also finds a checkbox by its words, and a date by the date search syntax.
 *
 * @param settings - The search.
 * @param now - The time of the search, which the date search syntax counts back from. Now by
 *   default.
 * @returns What it looks for.
 * @throws {@link EditError} When a regular expression search's pattern does not read.
 */
export function searchQuery(settings: SearchSettings, now = new Date()): SearchQuery {
  if (settings.operator === 'RegEx') {
    return regexQuery(settings);
  }
  // The case is the phrase's to match, so the search compares the text in its own case.
  const fold = (text: string) => foldSearchText(text, { ...settings, caseSensitive: true });
  const { wanted, unwanted, dates } = searchTerms(settings);
  const whole = settings.operator === 'WholeWord';
  const terms = wanted.map((phrase) => phrasePattern(fold(phrase), settings, whole));
  const places = (text: string) => {
    const compared = fold(text);
    return terms.flatMap((term) => placesOf(compared, term));
  };
  const nots = unwanted.map((phrase) => phrasePattern(fold(phrase), settings, false));
  return {
    everything: settings.search.trim() === '*',
    terms: terms.length,
    nots: nots.length,
    dates: dates.length,
    dated: (item) =>
      dates.every(({ by, term }) => matchesDateTerm(term, new Date(stampTime(item[by])), now)),
    found: (text) => {
      const compared = fold(text);
      return terms.map((term) => placesOf(compared, term).length > 0);
    },
    excluded: (text) => {
      const compared = fold(text);
      return nots.some((term) => placesOf(compared, term).length > 0);
    },
    ranges: (text) => merged(places(text)),
    count: (text) => merged(places(text), true).length,
    foundValue: (value) => wanted.map((term) => termFinds(term, value, now)),
    excludedValue: (value) => unwanted.some((term) => termFinds(term, value, now)),
  };
}
