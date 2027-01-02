/**
 * The words that a merge of some paragraphs has, where it has each word that a side typed between the
 * words that it was typed between, and none that a side took away. The ends of paragraphs count too.
 */
import type { Sides } from './page-merge.ts';
import { isWord } from './word-hunks.ts';
import { waysBetween } from './word-ways.ts';
import type { Word } from './word-ways.ts';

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

/** The words and marks of a paragraph, and whether the base has no such paragraph, and both sides do. */
export interface Words {
  texts: readonly string[];
  isNew: boolean;
}

/** The text of some paragraphs: each one's words, with an end, which has no text, before each and after all. */
export const withEnds = (paragraphs: readonly (readonly string[])[]): string[] => [
  ...paragraphs.flatMap((texts) => ['', ...texts]),
  '',
];

/** The words of some paragraphs, with an end before each and after all. */
const wordsOf = (paragraphs: readonly Words[]): Word[] => [
  ...paragraphs.flatMap(({ texts, isNew }) => ['', ...texts].map((text) => ({ text, isNew }))),
  { text: '', isNew: false },
];

/** The words and the ends of a text, without its marks. */
const textsOf = (words: readonly Word[]) =>
  words.flatMap(({ text }) => (text === '' || isWord(text) ? [text] : []));

/** What a side changed, by each of the best ways to match it with the base. */
const changesBy = (base: readonly Word[], side: readonly Word[]): Change[][] =>
  waysBetween(base, side).map((hunks) =>
    hunks.map(({ start, end, nowStart, nowEnd }) => ({
      start,
      end,
      put: textsOf(side.slice(nowStart, nowEnd)),
    })),
  );

/** Where a paragraph starts in the words of some. Of a blank one, that is the end before it. */
function startOf(paragraphs: readonly Words[], at: number): number {
  const { length } = withEnds(paragraphs.slice(0, at).map(({ texts }) => texts));
  return paragraphs[at]!.texts.length > 0 ? length : length - 1;
}

/**
 * Whether a paragraph that reads the same in the base and in a side is the same one by each of the best
 * ways to match all that is given of the two.
 *
 * @param before - How many paragraphs of the base stand before it.
 * @param nowBefore - How many paragraphs of the side stand before it.
 */
export function isFixed(
  base: readonly Words[],
  side: readonly Words[],
  before: number,
  nowBefore: number,
): boolean {
  const start = startOf(base, before);
  const end = start + Math.max(1, base[before]!.texts.length);
  return waysBetween(wordsOf(base), wordsOf(side)).every((hunks) => {
    const last = hunks.findLast((hunk) => hunk.start <= start);
    const moved = last ? last.nowEnd - last.end : 0;
    return (
      start + moved === startOf(side, nowBefore) &&
      hunks.every((hunk) => hunk.end <= start || end <= hunk.start)
    );
  });
}

const isSame = (one: readonly string[], other: readonly string[]) =>
  one.length === other.length && one.every((word, at) => word === other[at]);

/** Whether a text has some words in a row. */
export const hasRun = (text: readonly string[], words: readonly string[]) =>
  text.some((_, at) => isSame(text.slice(at, at + words.length), words));

/** What a side put in at a place, as the words of the paragraph there, and the paragraphs beside it. */
interface Parts {
  words: readonly string[];
  beside: readonly string[];
}

/**
 * What a merge has where both sides put words in at one place: the words of the paragraph there, and the
 * new paragraphs of both beside it. Each has two orders.
 */
function bothPut(
  one: readonly string[],
  other: readonly string[],
  base: readonly Word[],
  at: number,
): Step[] {
  const [isStart, isEnd] = [!base[at - 1]?.text, !base[at]?.text];
  const isBefore = isStart && (!isEnd || one.at(-1) === '' || other.at(-1) === '');
  const partsOf = (put: readonly string[]): Parts => {
    if (!put.includes('') || !(isStart || isEnd)) {
      return { words: put, beside: [] };
    }
    const cut = isBefore ? put.lastIndexOf('') + 1 : put.indexOf('');
    const [first, last] = [put.slice(0, cut), put.slice(cut)];
    return isBefore ? { words: last, beside: first } : { words: first, beside: last };
  };
  const [mine, their] = [partsOf(one), partsOf(other)];
  const words = { one: mine.words, other: isSame(mine.words, their.words) ? [] : their.words };
  const beside = { one: mine.beside, other: their.beside };
  return isBefore ? [beside, words] : [words, beside];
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
    if (isOne && isSame(put, next.put)) {
      continue;
    }
    if (isOne && start === end) {
      left.shift();
      add(start, end, bothPut(put, next.put, base, start));
    } else if (next && isInOther(change, next)) {
      left.shift();
      const longer = put.length > next.put.length ? put : next.put;
      add(start, Math.max(end, next.end), [{ one: longer, other: [] }]);
    } else if (next && (isOne || next.start < end)) {
      if (put.length > 0 || next.put.length > 0) {
        return undefined;
      }
      left[0] = { ...change, end: Math.max(end, next.end) };
    } else {
      add(start, end, [{ one: put, other: [] }]);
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
 * Each place of a text where a merge of some paragraphs can end that starts at one of some places. The
 * merge holds what both sides changed by each of the best ways to read that. Where two ways give two
 * texts, nothing says which one is right, so there is no such place.
 */
export function endsOfBoth(
  text: readonly string[],
  starts: readonly number[],
  { base, ours, theirs }: Sides<readonly Words[]>,
): number[] {
  const words = wordsOf(base);
  const [mine, other] = [changesBy(words, wordsOf(ours)), changesBy(words, wordsOf(theirs))];
  const ends = mine.map((changes, way) => {
    const steps = bothMade(words, changes, other[way]!);
    return steps?.reduce((from, step) => endsOf(text, from, step), starts) ?? [];
  });
  return ends[0]!.filter((end) => ends.every((each) => each.includes(end)));
}
