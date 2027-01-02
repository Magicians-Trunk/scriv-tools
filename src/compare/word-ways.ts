/**
 * The best ways to match the words of two versions of some paragraphs: each keeps as many words as the two
 * have in common, and with them as many ends of paragraphs and marks of punctuation as it can. Of like
 * words, any one can be the one that went.
 */
import type { WordHunk } from './align.ts';
import { matches } from './diff.ts';
import { isWord, stretchesByRuns } from './word-hunks.ts';

/** A word or a mark of punctuation of a paragraph, or the end of one, which has no text. */
export interface Word {
  text: string;
  /** Whether it is in a paragraph that both sides have, and the base has not. */
  isNew: boolean;
}

/**
 * The most pairs of words that the search for the best ways compares, so that two long texts take no more
 * memory than a picture does. Over it, the search matches the words first, and then the rest between them.
 */
const PAIR_LIMIT = 4_000_000;

/** What a word that stays counts, where a mark or an end counts one: more than all of those there can be. */
const WORD_WORTH = 65_536;

/** Whether a word of the base can be one of a side. */
const isLike = (one: Word, other: Word) => one.text === other.text && !other.isNew;

/** One way for two longer texts, with the words matched first, and the rest between them. */
function oneWay(base: readonly Word[], side: readonly Word[]): WordHunk[] {
  const [was, now] = [base, side].map((pieces) => ({
    pieces,
    first: [...pieces.keys()].filter((at) => isWord(pieces[at]!.text)),
  }));
  const runs = matches(
    was!.first.map((at) => base[at]!),
    now!.first.map((at) => side[at]!),
    isLike,
  );
  return stretchesByRuns(was!, now!, runs, isLike);
}

/** What the best way keeps of two texts from each place of the one and of the other on. */
interface Scores {
  /** The score from a place of the base and a place of the side on. */
  from: (at: number, now: number) => number;
  /** What two words that match there add to it, or nothing where they do not. */
  pair: (at: number, now: number) => number;
}

/** Scores each place of two texts. Each word is a number there, so that the many pairs compare fast. */
function scoresOf(base: readonly Word[], side: readonly Word[]): Scores {
  const numbers = new Map([...new Set(base.map(({ text }) => text))].map((text, at) => [text, at]));
  const was = Int32Array.from(base, ({ text }) => numbers.get(text)!);
  const next = Int32Array.from(side, ({ text, isNew }) => (isNew ? -1 : (numbers.get(text) ?? -1)));
  const worth = Uint32Array.from(base, ({ text }) => (isWord(text) ? WORD_WORTH : 1));
  const [length, width] = [side.length, side.length + 1];
  const scores = new Uint32Array((base.length + 1) * width);
  for (let at = base.length - 1; at >= 0; at -= 1) {
    const [word, kept, row] = [was[at]!, worth[at]!, at * width];
    for (let now = length - 1; now >= 0; now -= 1) {
      const place = row + now;
      // A match of the two words here is never worse than a way without it.
      scores[place] =
        next[now] === word
          ? kept + scores[place + width + 1]!
          : Math.max(scores[place + width]!, scores[place + 1]!);
    }
  }
  return {
    from: (at, now) => scores[at * width + now]!,
    pair: (at, now) => (was[at] === next[now] ? worth[at]! : 0),
  };
}

/**
 * A best way that matches each word as early as it can. Where a word can be typed or taken away next, the
 * typed one comes first with `isTypedFirst`.
 */
function earlyWay(
  { from, pair }: Scores,
  length: number,
  nowLength: number,
  isTypedFirst: boolean,
): WordHunk[] {
  const hunks: WordHunk[] = [];
  let [start, nowStart] = [0, 0];
  const close = (end: number, nowEnd: number) => {
    if (end > start || nowEnd > nowStart) {
      hunks.push({ start, end, nowStart, nowEnd });
    }
  };
  let [at, now] = [0, 0];
  while (at < length && now < nowLength) {
    const score = from(at, now);
    const own = pair(at, now);
    const canType = from(at, now + 1) === score;
    if (own > 0 && own + from(at + 1, now + 1) === score) {
      close(at, now);
      [at, now] = [at + 1, now + 1];
      [start, nowStart] = [at, now];
    } else if (canType && (isTypedFirst || from(at + 1, now) !== score)) {
      now += 1;
    } else {
      at += 1;
    }
  }
  close(length, nowLength);
  return hunks;
}

/** Two best ways, which differ where a word can be typed or taken away next. */
function earlyWays(base: readonly Word[], side: readonly Word[]): WordHunk[][] {
  if (base.length * side.length > PAIR_LIMIT) {
    const way = oneWay(base, side);
    return [way, way];
  }
  const scores = scoresOf(base, side);
  return [true, false].map((isTypedFirst) =>
    earlyWay(scores, base.length, side.length, isTypedFirst),
  );
}

/** Four best ways to match a side with the base, two from the start and two from the end, each as the stretches that differ, by their places. */
export function waysBetween(base: readonly Word[], side: readonly Word[]): WordHunk[][] {
  const late = earlyWays(base.toReversed(), side.toReversed()).map((hunks) =>
    hunks.toReversed().map(({ start, end, nowStart, nowEnd }) => ({
      start: base.length - end,
      end: base.length - start,
      nowStart: side.length - nowEnd,
      nowEnd: side.length - nowStart,
    })),
  );
  return [...earlyWays(base, side), ...late];
}
