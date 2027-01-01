/**
 * How the library lines up two versions of a text. Paragraphs have no identity, so it lines them
 * up by their words: those that read the same first, then, between those, the ones most alike.
 * A paragraph that keeps its words is the same paragraph whatever its style, so a restyle reads as
 * a restyle.
 */
import { matches } from './diff.ts';
import type { Match } from './diff.ts';
import { matchesBeside } from './diff-beside.ts';

const WORDS = new Intl.Segmenter('en', { granularity: 'word' });

/** How alike two paragraphs must be, by the words they share, to be one paragraph changed. */
const ALIKE = 0.5;

/**
 * Above this many pairs of elements, the library does not score them each against each: it pairs
 * each with the one at its place.
 */
const PAIR_LIMIT = 250_000;

/** The paragraph separator, which no word holds, and which joins nothing before it or after it. */
const APART = '\u2029';

/**
 * The pieces that some texts come to: words, spaces and punctuation, in order, for each text. It
 * cuts them all in one go, as one text with `APART` between, so each text is cut as it is alone.
 *
 * A caller gives all the texts of a document at once. Each cut makes iterators of several KB outside
 * the JavaScript heap, which stay until the next full collection. A cut for each paragraph held more
 * than a GB in a save of 80,000 changed paragraphs.
 */
function cutEach(texts: readonly string[]): Intl.SegmentData[][] {
  const [first] = texts;
  if (first === undefined) {
    return [];
  }
  const cut: Intl.SegmentData[][] = texts.map(() => []);
  let at = 0;
  let end = first.length;
  for (const piece of WORDS.segment(texts.join(APART))) {
    if (piece.index === end) {
      at += 1;
      end += 1 + texts[at]!.length;
    } else {
      cut[at]!.push(piece);
    }
  }
  return cut;
}

/** Each text as its words, with the spaces and punctuation between them. */
export const textTokens = (texts: readonly string[]): string[][] =>
  cutEach(texts).map((pieces) => pieces.map(({ segment }) => segment));

/**
 * The words of each text, each once.
 *
 * @param texts - The texts.
 * @returns For each text, its words, without the spaces and punctuation between them.
 */
export const wordSets = (texts: readonly string[]): Set<string>[] =>
  cutEach(texts).map(
    (pieces) =>
      new Set(pieces.filter(({ isWordLike }) => isWordLike).map(({ segment }) => segment)),
  );

/** The words of two texts, and the runs of words that match. */
export interface WordRuns {
  /** The words of the old text, in order, without what stands between them. */
  was: string[];
  /** The words of the new text, in order, without what stands between them. */
  now: string[];
  /** The runs of words that both texts have, in order. */
  runs: Match[];
}

/** The words of two texts, in order, without what stands between them, and the runs that match. */
export function wordRuns(was: string, now: string): WordRuns {
  const [old, next] = cutEach([was, now]).map((pieces) =>
    pieces.filter(({ isWordLike }) => isWordLike).map(({ segment }) => segment),
  );
  return { was: old!, now: next!, runs: matches(old!, next!) };
}

/**
 * How much of their words two sets share, from 0 to 1.
 *
 * @param a - One text's words, as `wordSets` gives them.
 * @param b - The other's.
 * @returns Twice the words they share over the words of both. 0 when either has none.
 */
export function likeness(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) {
    return 0;
  }
  const shared = [...a].filter((word) => b.has(word)).length;
  return (2 * shared) / (a.size + b.size);
}

/** Whether two paragraphs share enough of their words to be one paragraph changed. */
export function areAlike(was: string, now: string): boolean {
  const [old, next] = wordSets([was, now]);
  return likeness(old!, next!) >= ALIKE;
}

/** A paragraph of each version, or of one: one with only `was` went, one with only `now` came. */
export interface AlignedLine {
  /** The paragraph's index in the old version, from 0. None for a paragraph that came. */
  was?: number;
  /** The paragraph's index in the new version, from 0. None for a paragraph that went. */
  now?: number;
}

/**
 * The pairing, in order, of the elements of two lists that scores most in all.
 *
 * @param rows - How many elements the first list has.
 * @param columns - How many elements the second list has.
 * @param score - What a pair of the first list's `i` and the second's `j` scores, at least 0, or
 *   `undefined` where the two may not pair.
 * @returns The pairs, as indexes into each list, in order. Above 250,000 pairs in all, it scores
 *   none against another: each element pairs with the one at its place, where `score` lets them.
 */
export function bestPairs(
  rows: number,
  columns: number,
  score: (i: number, j: number) => number | undefined,
): [number, number][] {
  if (rows * columns > PAIR_LIMIT) {
    const places = Array.from({ length: Math.min(rows, columns) }, (_, at) => at);
    return places.filter((at) => score(at, at) !== undefined).map((at) => [at, at]);
  }
  const scores = Array.from({ length: rows }, (_, i) =>
    Array.from({ length: columns }, (__, j) => score(i, j)),
  );
  const best = Array.from({ length: rows + 1 }, () => Array.from({ length: columns + 1 }, () => 0));
  const paired = (i: number, j: number) => {
    const scored = scores[i]![j];
    return scored === undefined ? -1 : scored + best[i + 1]![j + 1]!;
  };
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = columns - 1; j >= 0; j -= 1) {
      best[i]![j] = Math.max(paired(i, j), best[i + 1]![j]!, best[i]![j + 1]!);
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < rows && j < columns) {
    if (best[i]![j] === paired(i, j)) {
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (best[i]![j] === best[i + 1]![j]) {
      i += 1;
    } else {
      j += 1;
    }
  }
  return pairs;
}

/**
 * The best pairing, in order, of the paragraphs between two that read the same. Where there are
 * too many to score each against each, they pair as they come, first with first, however alike.
 */
function pairAlike(
  was: readonly string[],
  now: readonly string[],
  mayPair: (i: number, j: number) => boolean,
): [number, number][] {
  if (was.length * now.length > PAIR_LIMIT) {
    const places = Array.from({ length: Math.min(was.length, now.length) }, (_, at) => at);
    return places.filter((at) => mayPair(at, at)).map((at) => [at, at]);
  }
  const words = wordSets([...was, ...now]);
  const [wasWords, nowWords] = [words.slice(0, was.length), words.slice(was.length)];
  // One paragraph in place of one is that paragraph rewritten, if it keeps any of its words.
  const alike = was.length === 1 && now.length === 1 ? Number.MIN_VALUE : ALIKE;
  return bestPairs(was.length, now.length, (i, j) => {
    if (!mayPair(i, j)) {
      return undefined;
    }
    const scored = likeness(wasWords[i]!, nowWords[j]!);
    return scored >= alike ? scored : undefined;
  });
}

/**
 * The paragraph of the old version that each paragraph put in by another version is there, by the
 * new version's index of it: none for one that the other version adds.
 */
function placesIn(
  was: readonly string[],
  { now, key }: { now: readonly string[]; key: readonly string[] },
  wasKey: readonly string[],
  put: readonly Match[],
): Map<number, number | undefined> {
  if (put.length === 0) {
    return new Map();
  }
  const lines = alignParagraphs(was, now, { was: wasKey, now: key });
  const places = new Map(lines.map((line) => [line.now, line.was]));
  return new Map(
    put.flatMap(({ a, b, length }) =>
      Array.from({ length }, (_, at): [number, number | undefined] => [b + at, places.get(a + at)]),
    ),
  );
}

/** The pairs of elements that some runs match, one by one. */
const pairsOf = (runs: readonly Match[]) =>
  runs.flatMap(({ a, b, length }) =>
    Array.from({ length }, (_, at): [number, number] => [a + at, b + at]),
  );

/**
 * The runs that match, without the blank paragraphs that keep two alike ones apart. One blank
 * paragraph reads as any other, so a match of two says little. Where a paragraph is before one in the
 * old version and what it became is after it in the new one, they are two different blank ones.
 */
function withoutLooseBlanks(
  was: readonly string[],
  now: readonly string[],
  runs: readonly Match[],
  mayPair: (i: number, j: number) => boolean,
): Match[] {
  const kept: [number, number][] = [];
  let blanks: [number, number][] = [];
  for (const [i, j] of [...pairsOf(runs), [was.length, now.length] as const]) {
    if (was[i] === '') {
      blanks.push([i, j]);
      continue;
    }
    if (blanks.length > 0) {
      const [a, b] = kept.at(-1) ?? [-1, -1];
      const alike = pairAlike(was.slice(a + 1, i), now.slice(b + 1, j), (row, column) =>
        mayPair(a + 1 + row, b + 1 + column),
      ).map(([row, column]) => [a + 1 + row, b + 1 + column] as const);
      kept.push(...blanks.filter(([x, y]) => alike.every(([c, d]) => c < x === d < y)));
      blanks = [];
    }
    kept.push([i, j]);
  }
  return kept.slice(0, -1).map(([a, b]) => ({ a, b, length: 1 }));
}

/**
 * Lines up two versions' paragraphs, each given as its text, in order. `key` says what must match
 * for two to read the same, when that is more than their text.
 *
 * @param was - The old version's paragraphs, as their text.
 * @param now - The new version's paragraphs, as their text.
 * @param key - What each paragraph of each version must match on to read the same. Their text by
 *   default.
 * @param beside - Another version of the old one: its paragraphs' text, and what each must match on.
 *   Where a change fits at more than one place, the lines put it where that version has it.
 * @returns A line for each paragraph of either version, in reading order. Between two that read
 *   the same, paragraphs that share enough words pair as one changed, and the rest come as they
 *   went (`was` only) before they came (`now` only). Where more than 250,000 pairs lie between two
 *   that read the same, each pairs with the one at its place instead.
 */
export function alignParagraphs(
  was: readonly string[],
  now: readonly string[],
  key: { was: readonly string[]; now: readonly string[] } = { was, now },
  beside?: { now: readonly string[]; key: readonly string[] },
): AlignedLine[] {
  const lines: AlignedLine[] = [];
  let a = 0;
  let b = 0;
  const same = (count: number) => {
    for (let at = 0; at < count; at += 1) {
      lines.push({ was: a + at, now: b + at });
    }
    a += count;
    b += count;
  };
  const apart = (wasEnd: number, nowEnd: number) => {
    for (; a < wasEnd; a += 1) {
      lines.push({ was: a });
    }
    for (; b < nowEnd; b += 1) {
      lines.push({ now: b });
    }
  };
  // Beside another version, blank paragraphs can be left to match here.
  const rest = (wasEnd: number, nowEnd: number) => {
    const [wasStart, nowStart] = [a, b];
    const left = beside ? matches(key.was.slice(a, wasEnd), key.now.slice(b, nowEnd)) : [];
    for (const match of left) {
      apart(wasStart + match.a, nowStart + match.b);
      same(match.length);
    }
    apart(wasEnd, nowEnd);
  };
  const found = beside
    ? matchesBeside(key.was, key.now, beside.key)
    : { runs: matches(key.was, key.now), put: [] };
  const others = beside && placesIn(was, beside, key.was, found.put);
  const mayPair = (i: number, j: number) => !others?.has(j) || others.get(j) === i;
  const gap = (wasEnd: number, nowEnd: number) => {
    const [wasStart, nowStart] = [a, b];
    for (const [i, j] of pairAlike(was.slice(a, wasEnd), now.slice(b, nowEnd), (row, column) =>
      mayPair(wasStart + row, nowStart + column),
    )) {
      rest(wasStart + i, nowStart + j);
      same(1);
    }
    rest(wasEnd, nowEnd);
  };
  const runs = beside ? withoutLooseBlanks(was, now, found.runs, mayPair) : found.runs;
  for (const match of runs) {
    gap(match.a, match.b);
    same(match.length);
  }
  gap(was.length, now.length);
  return lines;
}

/** Words that changed: `start` to `end` of the old text, and what stands there now. */
export interface WordHunk {
  /** Where the words start in the old text, as a character offset. */
  start: number;
  /** Where they end in the old text, as a character offset past the last. */
  end: number;
  /** Where the same words sit in the new text. */
  nowStart: number;
  /** Where they end in the new text, as a character offset past the last. */
  nowEnd: number;
}

/** Where each piece starts, by the lengths of those before it, and where the last ends. */
function offsets(lengths: number[]): number[] {
  let total = 0;
  return [0, ...lengths.map((length) => (total += length))];
}

/** How many characters a piece of text holds. */
const lengthOf = (token: string) => token.length;

/**
 * The stretches of two texts that differ, word by word, in order.
 *
 * @param was - The old text.
 * @param now - The new text.
 * @param beside - Another version of the old text. Where a change fits at more than one place, it goes
 *   where that version has it.
 * @returns Each stretch that differs, in order. None when the texts read the same.
 */
export function alignWords(was: string, now: string, beside?: string): WordHunk[] {
  if (beside === undefined) {
    const [wasTokens, nowTokens] = textTokens([was, now]);
    return changedStretches(wasTokens!, nowTokens!, lengthOf);
  }
  const [wasTokens, nowTokens, others] = textTokens([was, now, beside]);
  const { runs } = matchesBeside(wasTokens!, nowTokens!, others!);
  return stretchesBetween(wasTokens!, nowTokens!, lengthOf, runs);
}

/**
 * The stretches of two texts, each given as its pieces in order, that differ, piece by piece.
 *
 * @param a - The old text's pieces.
 * @param b - The new text's pieces.
 * @param length - How many characters of its text a piece holds.
 * @param equal - Whether two pieces read the same. `Object.is` by default.
 * @returns Each stretch that differs, as character offsets, in order. None when they read the
 *   same.
 */
export function changedStretches<T>(
  a: T[],
  b: T[],
  length: (piece: T) => number,
  equal?: (first: T, second: T) => boolean,
): WordHunk[] {
  return stretchesBetween(a, b, length, matches(a, b, equal));
}

/** The stretches between the runs of two texts' pieces that match, as character offsets, in order. */
function stretchesBetween<T>(
  a: T[],
  b: T[],
  length: (piece: T) => number,
  found: readonly Match[],
): WordHunk[] {
  const at = offsets(a.map(length));
  const to = offsets(b.map(length));
  const hunks: WordHunk[] = [];
  let i = 0;
  let j = 0;
  const gap = (wasEnd: number, nowEnd: number) => {
    if (i === wasEnd && j === nowEnd) {
      return;
    }
    hunks.push({ start: at[i]!, end: at[wasEnd]!, nowStart: to[j]!, nowEnd: to[nowEnd]! });
  };
  for (const match of found) {
    gap(match.a, match.b);
    i = match.a + match.length;
    j = match.b + match.length;
  }
  gap(a.length, b.length);
  return hunks;
}
