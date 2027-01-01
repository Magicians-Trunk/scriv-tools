/**
 * Where words went in a changed text. The words themselves can stand at more than one place, so
 * the text around them tells one place from another. It uses no likeness: a place is sure, or the
 * places that can be the one come back together.
 */
import { wordPlaces } from './text-words.ts';

/** Some words at a place in the paragraphs of a text. */
export interface WordsPlace {
  /** Which paragraph holds them. */
  paragraph: number;
  /** The paragraph's text. */
  text: string;
  start: number;
  end: number;
}

/** Where words went. */
export interface Went<Place extends WordsPlace = WordsPlace> {
  /** Whether no other place, and no other words, can be meant. */
  isSure: boolean;
  /** Each place that can be theirs, in order. None where the words went out. */
  places: Place[];
}

/** The words beside a place, or nothing at an end of its paragraph. */
interface Beside {
  before: string | undefined;
  after: string | undefined;
}

/** Whether two places in one text are the same. */
export const isAt = (one: WordsPlace, other: WordsPlace): boolean =>
  one.paragraph === other.paragraph && one.start === other.start && one.end === other.end;

/** Whether two places in one text share a character. */
export const isOver = (one: WordsPlace, other: WordsPlace): boolean =>
  one.paragraph === other.paragraph && one.start < other.end && other.start < one.end;

/** Whether two texts share a word. */
export function shareWord(one: string, other: string): boolean {
  const words = new Set(wordPlaces(one).map(({ word }) => word));
  return wordPlaces(other).some(({ word }) => words.has(word));
}

/** The places that share no character with any of some others. */
export const outside = <Place extends WordsPlace>(
  places: readonly Place[],
  others: readonly WordsPlace[],
): Place[] => places.filter((place) => !others.some((other) => isOver(place, other)));

/** The words right before and right after a place, with where they start and end. */
function besideOf({ text, start, end }: WordsPlace) {
  const words = wordPlaces(text);
  return {
    before: words.findLast((word) => word.end <= start),
    after: words.find((word) => word.start >= end),
  };
}

/** The words right before and right after a place. */
export function wordsBeside(place: WordsPlace): Beside {
  const { before, after } = besideOf(place);
  return { before: before?.word, after: after?.word };
}

/** A place in words: what it holds, with the word on each side of it. */
export function placeInWords(place: WordsPlace): string {
  const { before, after } = besideOf(place);
  return place.text.slice(before?.start ?? place.start, after?.end ?? place.end);
}

/** Whether a place starts and ends where a word does. */
function isWhole({ text, start, end }: WordsPlace): boolean {
  return wordPlaces(text).every(
    (word) => !(word.start < start && start < word.end) && !(word.start < end && end < word.end),
  );
}

/**
 * Each place in some paragraphs that holds the same words as `place`. Where `place` holds whole
 * words, so does each of them.
 */
export function placesLike(place: WordsPlace, paragraphs: readonly string[]): WordsPlace[] {
  const words = place.text.slice(place.start, place.end);
  if (words === '') {
    return [];
  }
  const whole = isWhole(place);
  const found: WordsPlace[] = [];
  for (const [paragraph, text] of paragraphs.entries()) {
    for (let start = text.indexOf(words); start !== -1; start = text.indexOf(words, start + 1)) {
      const at = { paragraph, text, start, end: start + words.length };
      if (!whole || isWhole(at)) {
        found.push(at);
      }
    }
  }
  return found;
}

/** Whether two places are at one spot of paragraphs that read the same. */
const isSameSpot = (was: WordsPlace, now: WordsPlace) =>
  was.text === now.text && was.start === now.start;

/** Whether the same words are on both sides of two places. */
export function isBetweenSame(was: WordsPlace, now: WordsPlace): boolean {
  const [one, other] = [wordsBeside(was), wordsBeside(now)];
  return one.before === other.before && one.after === other.after;
}

/** Whether the same word is on one side of two places. */
export function isBesideSame(was: WordsPlace, now: WordsPlace): boolean {
  const [one, other] = [wordsBeside(was), wordsBeside(now)];
  return (
    (one.before !== undefined && one.before === other.before) ||
    (one.after !== undefined && one.after === other.after)
  );
}

/** Whether no word is between two places of one paragraph, or one is over the other. */
function isBesideEach(one: WordsPlace, other: WordsPlace): boolean {
  const [first, last] = one.start <= other.start ? [one, other] : [other, one];
  return (
    one.paragraph === other.paragraph &&
    wordPlaces(one.text).every((word) => word.end <= first.end || word.start >= last.start)
  );
}

/** How many places are in the run of the same words, side by side, that a place is in. */
function runLength(place: WordsPlace, places: readonly WordsPlace[]): number {
  const run = new Set([place]);
  // A set gives each place that comes in while the loop runs.
  for (const each of run) {
    for (const other of places) {
      if (!isAt(place, other) && isBesideEach(each, other)) {
        run.add(other);
      }
    }
  }
  return run.size;
}

/** What shows that an old place and a new one are one. */
export type PlaceSign = (was: WordsPlace, now: WordsPlace) => boolean;

/** What shows that two places are one, the surest first. */
const SIGNS: readonly PlaceSign[] = [isSameSpot, isBetweenSame, isBesideSame];

/** Whether a word stands on each side of a place, and the same ones at the other place. */
export function isBetweenWords(was: WordsPlace, now: WordsPlace): boolean {
  const { before, after } = wordsBeside(was);
  return before !== undefined && after !== undefined && isBetweenSame(was, now);
}

/** Whether two places are at the same end of their paragraphs, with the same word on the other side. */
export function isAtSameEnd(was: WordsPlace, now: WordsPlace): boolean {
  const { before, after } = wordsBeside(was);
  return (before === undefined) !== (after === undefined) && isBetweenSame(was, now);
}

/** Whether the paragraph of the new place holds the old one's whole, with the words at one spot in it. */
function isHeldWhole(was: WordsPlace, now: WordsPlace): boolean {
  const from = now.start - was.start;
  const to = from + was.text.length;
  const starts = wordPlaces(now.text);
  return (
    from >= 0 &&
    now.text.slice(from, to) === was.text &&
    !starts.some(({ start, end }) => (start < from && from < end) || (start < to && to < end))
  );
}

/** What proves that two places are one, where a word on one side alone does not. */
export const PROOFS: readonly PlaceSign[] = [isSameSpot, isHeldWhole, isBetweenWords];

/**
 * Where the words of a place went.
 *
 * @param place - The place, which is one of `was`.
 * @param was - Each place that held the same words before.
 * @param now - Each place that holds them now.
 * @param signs - What shows that two places are one, the surest first.
 */
export function wentTo<Place extends WordsPlace>(
  place: WordsPlace,
  was: readonly WordsPlace[],
  now: readonly Place[],
  signs = SIGNS,
): Went<Place> {
  // Words that repeat side by side are at more than one place, and the link is on one of them.
  const olds = new Set(was.filter((each) => each === place || !isOver(each, place)));
  const news = new Set(now);
  // Where one of some words that repeat side by side comes or goes, no sign tells which it is.
  const fitsRun = (old: WordsPlace, each: Place) => runLength(old, was) === runLength(each, now);
  for (const isOne of signs) {
    const pairs = [...olds].map((old) => ({
      old,
      fits: [...news].filter((each) => isOne(old, each) && fitsRun(old, each)),
    }));
    for (const { old, fits } of pairs) {
      const rivals = pairs.filter((each) => fits.some((fit) => each.fits.includes(fit)));
      // Paragraphs that read the same are one as good as the other, so they pair in order.
      const isPaired = fits.length === rivals.length && (isOne === isSameSpot || fits.length === 1);
      if (fits.length === 0 || !isPaired) {
        continue;
      }
      const found = fits[rivals.findIndex((each) => each.old === old)]!;
      if (old === place) {
        return { isSure: true, places: [found] };
      }
      olds.delete(old);
      news.delete(found);
    }
  }
  const isOnly = news.size === 1 && olds.size === 1 && fitsRun(place, [...news][0]!);
  return { isSure: news.size === 0 || isOnly, places: [...news] };
}
