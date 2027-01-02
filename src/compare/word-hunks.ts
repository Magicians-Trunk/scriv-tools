/**
 * The words that one version of a paragraph changed, for a merge. The spaces between words are alike, so
 * a comparison can match more of them, and fewer words. A word that both versions have then reads as
 * taken away here and typed there.
 */
import { alignWords, changedStretches, textTokens } from './align.ts';
import type { WordHunk } from './align.ts';
import { matches } from './diff.ts';
import type { Match } from './diff.ts';
import { matchesBeside } from './diff-beside.ts';

/** Whether a piece of text is a word. */
export const isWord = (piece: string) => /[\p{L}\p{N}]/u.test(piece);

/** The pieces of a text, where each starts, and which of them are words, by their places. */
function piecesOf(pieces: readonly string[]) {
  const first = [...pieces.keys()].filter((at) => isWord(pieces[at]!));
  const starts = [0];
  for (const piece of pieces) {
    starts.push(starts.at(-1)! + piece.length);
  }
  return { pieces, first, starts, words: first.map((at) => pieces[at]!) };
}

const lengthIn = (runs: readonly Match[]) => runs.reduce((sum, { length }) => sum + length, 0);

/**
 * The stretches of two lists of pieces that differ, by the places in each, with some pieces matched
 * first: each list names those by their places, and `runs` matches them. The rest match between them.
 */
export function stretchesByRuns<T>(
  was: { pieces: readonly T[]; first: readonly number[] },
  now: { pieces: readonly T[]; first: readonly number[] },
  runs: readonly Match[],
  equal?: (one: T, other: T) => boolean,
): WordHunk[] {
  const pairs = runs.flatMap(({ a, b, length }) =>
    Array.from({ length }, (_, at) => [was.first[a + at]!, now.first[b + at]!] as const),
  );
  const made: WordHunk[] = [];
  let [from, nowFrom] = [0, 0];
  for (const [to, nowTo] of [...pairs, [was.pieces.length, now.pieces.length] as const]) {
    const [start, nowStart] = [from, nowFrom];
    const found = changedStretches(
      was.pieces.slice(from, to),
      now.pieces.slice(nowFrom, nowTo),
      () => 1,
      equal,
    );
    made.push(
      ...found.map((hunk) => ({
        start: start + hunk.start,
        end: start + hunk.end,
        nowStart: nowStart + hunk.nowStart,
        nowEnd: nowStart + hunk.nowEnd,
      })),
    );
    [from, nowFrom] = [to + 1, nowTo + 1];
  }
  return made;
}

/**
 * The stretches of two texts that differ, as `alignWords` gives them, where those keep as many words as
 * the two texts have in common. Else it matches the words first, and the rest between them.
 */
export function wordHunks(was: string, now: string, beside?: string): WordHunk[] {
  const hunks = alignWords(was, now, beside);
  const [old, next, other] = textTokens([was, now, beside ?? was]).map(piecesOf);
  const kept = old!.first.filter((at) =>
    hunks.every(({ start, end }) => old!.starts[at]! < start || end <= old!.starts[at]!),
  );
  if (kept.length >= lengthIn(matches(old!.words, next!.words))) {
    return hunks;
  }
  const { runs } = matchesBeside(old!.words, next!.words, other!.words);
  return stretchesByRuns(old!, next!, runs).map(({ start, end, nowStart, nowEnd }) => ({
    start: old!.starts[start]!,
    end: old!.starts[end]!,
    nowStart: next!.starts[nowStart]!,
    nowEnd: next!.starts[nowEnd]!,
  }));
}
