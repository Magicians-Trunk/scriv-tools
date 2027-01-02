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

/** The pieces of a text, where each starts, and which of them are words. */
function piecesOf(pieces: readonly string[]) {
  const words = [...pieces.keys()].filter((at) => isWord(pieces[at]!));
  const starts = [0];
  for (const piece of pieces) {
    starts.push(starts.at(-1)! + piece.length);
  }
  return { pieces, words, starts, texts: words.map((at) => pieces[at]!) };
}

const lengthIn = (runs: readonly Match[]) => runs.reduce((sum, { length }) => sum + length, 0);

/**
 * The stretches of two texts that differ, as `alignWords` gives them, where those keep as many words as
 * the two texts have in common. Else it matches the words first, and the rest between them.
 */
export function wordHunks(was: string, now: string, beside?: string): WordHunk[] {
  const hunks = alignWords(was, now, beside);
  const [old, next, other] = textTokens([was, now, beside ?? '']).map(piecesOf);
  const kept = old!.words.filter((at) =>
    hunks.every(({ start, end }) => old!.starts[at]! < start || end <= old!.starts[at]!),
  );
  if (kept.length >= lengthIn(matches(old!.texts, next!.texts))) {
    return hunks;
  }
  const { runs } = matchesBeside(
    old!.texts,
    next!.texts,
    beside === undefined ? old!.texts : other!.texts,
  );
  const pairs = runs.flatMap(({ a, b, length }) =>
    Array.from({ length }, (_, at) => [old!.words[a + at]!, next!.words[b + at]!] as const),
  );
  const made: WordHunk[] = [];
  let [from, nowFrom] = [0, 0];
  for (const [to, nowTo] of [...pairs, [old!.pieces.length, next!.pieces.length] as const]) {
    const [start, nowStart] = [old!.starts[from]!, next!.starts[nowFrom]!];
    const found = changedStretches(
      old!.pieces.slice(from, to),
      next!.pieces.slice(nowFrom, nowTo),
      ({ length }) => length,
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
