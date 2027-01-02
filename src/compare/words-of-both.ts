/**
 * The words that a merge of some paragraphs has, where it has each word that a side typed between the
 * words that it was typed between, and none that a side took away.
 */
import { changedStretches } from './align.ts';
import type { WordHunk } from './align.ts';
import { matches } from './diff.ts';
import type { Sides } from './page-merge.ts';
import { stretchesByRuns } from './word-hunks.ts';

/** What one side has in place of the words of the base from `start` to `end`. */
interface Change {
  start: number;
  end: number;
  /** The words, with no text for each end of a paragraph between them. */
  put: readonly string[];
}

/** Words that come next in a merge: those of one text, and those of another that can be among them. */
interface Step {
  one: readonly string[];
  other: readonly string[];
}

/** The words of a paragraph, and whether the base has no such paragraph, and both sides do. */
export interface Words {
  texts: readonly string[];
  isNew: boolean;
}

/** A word of a paragraph, or the end of one, which has no text. */
type Word = Omit<Words, 'texts'> & { text: string };

/** The words of some paragraphs, with the ends between them. */
const wordsOf = (paragraphs: readonly Words[]): Word[] =>
  paragraphs.flatMap(({ texts, ...of }, at) =>
    [...(at > 0 ? [''] : []), ...texts].map((text) => ({ text, ...of })),
  );

const textsOf = (words: readonly { text: string }[]) =>
  words.flatMap(({ text }) => (text ? [text] : []));

const withoutEnds = (put: readonly string[]) => put.filter((text) => text !== '');

/** Whether a word of the base can be one of a side. */
const isLikeWord = (one: Word, other: Word) => one.text === other.text && !other.isNew;

/** The stretches that differ, with the words matched first, and the ends of paragraphs between them. */
function stretchesByWords(base: readonly Word[], side: readonly Word[]): WordHunk[] {
  const [was, now] = [base, side].map((pieces) => ({
    pieces,
    first: [...pieces.keys()].filter((at) => pieces[at]!.text !== ''),
  }));
  const runs = matches(
    was!.first.map((at) => base[at]!),
    now!.first.map((at) => side[at]!),
    isLikeWord,
  );
  return stretchesByRuns(was!, now!, runs, isLikeWord);
}

/**
 * What a side changed, by the stretches that differ. Words that it took or typed beside like ones can be
 * any of them. They are the last ones with `isLast`, or else the first.
 */
function changesIn(
  base: readonly Word[],
  side: readonly Word[],
  found: readonly WordHunk[],
  isLast: boolean,
): Change[] {
  const isLike = (at: number, now: number) => {
    const [one, other] = [base[at], side[now]];
    return one !== undefined && other !== undefined && isLikeWord(one, other);
  };
  const moved: WordHunk[] = [];
  for (const each of isLast ? found.toReversed() : found) {
    let { start, end, nowStart, nowEnd } = each;
    const beside = moved.at(-1);
    const by = isLast ? 1 : -1;
    // The word that the stretch gives up is like the one that it takes in.
    while (
      (start === end || nowStart === nowEnd) &&
      (isLast
        ? isLike(start, nowStart) && (!beside || end < beside.start)
        : isLike(end - 1, nowEnd - 1) && (!beside || beside.end < start))
    ) {
      [start, end, nowStart, nowEnd] = [start + by, end + by, nowStart + by, nowEnd + by];
    }
    moved.push({ start, end, nowStart, nowEnd });
  }
  return (isLast ? moved.toReversed() : moved).map((hunk) => ({
    start: hunk.start,
    end: hunk.end,
    put: side.slice(hunk.nowStart, hunk.nowEnd).map(({ text }) => text),
  }));
}

const gone = (changes: readonly Change[]) =>
  changes.reduce((sum, { start, end }) => sum + end - start, 0);

/**
 * How to match a side with the base: each paragraph with the one at its place, where the side has as many
 * and no more words stay otherwise, or the words and the ends of paragraphs as one, or the words first.
 */
const ORDERS = ['place', 'all', 'words'] as const;

/** A way to read what the sides changed, where their words allow more than one. */
interface Reading {
  order: (typeof ORDERS)[number];
  /** Whether a paragraph that only the two sides have is new, and not cut from one of the base. */
  isNewApart: boolean;
}

const READINGS = ORDERS.flatMap((order): Reading[] => [
  { order, isNewApart: true },
  { order, isNewApart: false },
]);

/** What a side changed in some paragraphs, by one reading. */
function changesTo(
  base: readonly Words[],
  side: readonly Words[],
  { order, isNewApart }: Reading,
  isLast: boolean,
): Change[] {
  const now = side.map((each) => ({ ...each, isNew: isNewApart && each.isNew }));
  const [words, others] = [wordsOf(base), wordsOf(now)];
  const inAll = (was: Word[], is: Word[]) =>
    changesIn(
      was,
      is,
      changedStretches(was, is, () => 1, isLikeWord),
      isLast,
    );
  if (order === 'words') {
    return changesIn(words, others, stretchesByWords(words, others), isLast);
  }
  const whole = inAll(words, others);
  if (order === 'all' || base.length !== now.length) {
    return whole;
  }
  let from = 0;
  const each = base.flatMap((was, at) => {
    const own = wordsOf([was]);
    const start = from;
    from += own.length + 1;
    return inAll(own, wordsOf([now[at]!])).map((change) => ({
      ...change,
      start: start + change.start,
      end: start + change.end,
    }));
  });
  return gone(each) <= gone(whole) ? each : whole;
}

const isSame = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((word, at) => word === other[at]);

/** Whether a text has some words in a row. */
const hasRun = (text: readonly string[], words: readonly string[]) =>
  text.some((_, at) => isSame(text.slice(at, at + words.length), words));

/** Where a place between two words is in its paragraph. */
type Edge = 'start' | 'end' | 'inside';

function edgeAt(base: readonly Word[], at: number): Edge {
  if (!base[at]?.text) {
    return 'end';
  }
  return base[at - 1]?.text ? 'inside' : 'start';
}

/** What a side put in at a place, as the words of the paragraph there, and the paragraphs beside it. */
function partsAt(put: readonly string[], edge: Edge) {
  if (edge === 'inside' || !put.includes('')) {
    return { words: withoutEnds(put), beside: [] };
  }
  const at = edge === 'start' ? put.lastIndexOf('') : put.indexOf('');
  const [first, last] = [withoutEnds(put.slice(0, at)), withoutEnds(put.slice(at))];
  return edge === 'start' ? { words: last, beside: first } : { words: first, beside: last };
}

/**
 * What a merge has where both sides put words in at one place: the words of the paragraph there, and the
 * new paragraphs of both beside it. Each has two orders.
 */
function bothPut(one: readonly string[], other: readonly string[], edge: Edge): Step[] {
  const [mine, their] = [partsAt(one, edge), partsAt(other, edge)];
  const words = { one: mine.words, other: isSame(mine.words, their.words) ? [] : their.words };
  const beside = { one: mine.beside, other: their.beside };
  return edge === 'start' ? [beside, words] : [words, beside];
}

/** Whether one side put words in right where the other put the same ones in, and took others away. */
const isInOther = (one: Change, other: Change) =>
  (one.start === one.end || other.start === other.end) &&
  (other.start === one.start || other.start === one.end) &&
  (hasRun(one.put, other.put) || hasRun(other.put, one.put));

/**
 * The words of the base with the changes of both sides. None where the two change the same words.
 */
function bothMade(
  base: readonly Word[],
  mine: readonly Change[],
  theirs: readonly Change[],
): Step[] | undefined {
  const steps: Step[] = [];
  const left = [...mine, ...theirs].toSorted((a, b) => a.start - b.start || a.end - b.end);
  let at = 0;
  const add = (from: number, to: number, made: readonly Step[]) => {
    steps.push({ one: textsOf(base.slice(at, from)), other: [] }, ...made);
    at = to;
  };
  for (let change = left.shift(); change; change = left.shift()) {
    const { start, end, put } = change;
    const [next] = left;
    const isOne = next?.start === start && next.end === end;
    const words = withoutEnds(put);
    if (isOne && isSame(words, withoutEnds(next.put))) {
      continue;
    }
    if (isOne && start === end) {
      left.shift();
      add(start, end, bothPut(put, next.put, edgeAt(base, start)));
    } else if (next && isInOther(change, next)) {
      left.shift();
      add(start, Math.max(end, next.end), [{ one: words, other: withoutEnds(next.put) }]);
    } else if (next && (isOne || next.start < end)) {
      if (words.length > 0 || withoutEnds(next.put).length > 0) {
        return undefined;
      }
      left[0] = { ...change, end: Math.max(end, next.end) };
    } else {
      add(start, end, [{ one: words, other: [] }]);
    }
  }
  return [...steps, { one: textsOf(base.slice(at)), other: [] }];
}

/** How many words of each text of a step a reading has passed. */
type Passed = readonly [one: number, other: number];

/** Each way to read one more word of a text as a word of a step, by what it has passed then. */
function pastWord(
  word: string | undefined,
  ways: readonly Passed[],
  { one, other }: Step,
): Passed[] {
  const next = new Map<string, Passed>();
  for (const [mine, their] of ways) {
    const isOne = mine < one.length && one[mine] === word;
    const isOther = their < other.length && other[their] === word;
    const found: Passed[] = [
      ...(isOne ? [[mine + 1, their] as const] : []),
      ...(isOther ? [[mine, their + 1] as const] : []),
      ...(isOne && isOther ? [[mine + 1, their + 1] as const] : []),
    ];
    found.forEach((way) => next.set(way.join(' '), way));
  }
  return [...next.values()];
}

/** Each place of a text where a step can end that starts at one of some places. */
export function endsOf(text: readonly string[], starts: readonly number[], step: Step): number[] {
  const ends = new Set<number>();
  const isWhole = ([one, other]: Passed) => one === step.one.length && other === step.other.length;
  for (const start of starts) {
    let ways: Passed[] = [[0, 0]];
    for (let at = start; ways.length > 0; at += 1) {
      if (ways.some(isWhole)) {
        ends.add(at);
      }
      ways = pastWord(text[at], ways, step);
    }
  }
  return [...ends];
}

/**
 * Each place of a text where a merge of some paragraphs can end that starts at one of some places. It
 * holds what both sides changed by one reading, whether they took or typed the first of some like words
 * or the last.
 */
export function endsOfBoth(
  text: readonly string[],
  starts: readonly number[],
  { base, ours, theirs }: Sides<readonly Words[]>,
): number[] {
  const words = wordsOf(base);
  const ends = READINGS.flatMap((reading) => {
    const [first, last] = [false, true].map((isLast) => {
      const mine = changesTo(base, ours, reading, isLast);
      const steps = bothMade(words, mine, changesTo(base, theirs, reading, isLast));
      return steps?.reduce((from, step) => endsOf(text, from, step), starts) ?? [];
    });
    return first!.filter((end) => last!.includes(end));
  });
  return [...new Set(ends)];
}
