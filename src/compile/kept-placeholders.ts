/**
 * Where the words of a placeholder are in a changed text: the places that the words of each
 * placeholder had in the old text, moved by the changes around them. A change that touches the
 * words leaves no place for them.
 */
import { alignWords } from '../compare/align.ts';
import type { WordHunk } from '../compare/align.ts';
import { nowAt } from './text-steps-back.ts';
import type { TextEdit } from './text-steps-back.ts';

/** Whether a stretch of text holds some of a place. */
export const holds = (stretch: TextEdit | { start: number; end: number }, place: TextEdit) =>
  stretch.start < place.end && place.start < stretch.end;

/**
 * A stretch that differs, without the letters at its start and its end that both texts share. A
 * word that a placeholder's value starts, such as "1th" of "<$n>th", then changes only where its
 * letters do, as "1th" to "1st" changes "th" alone.
 */
function narrowed(was: string, now: string, hunk: WordHunk): WordHunk {
  let { start, end, nowStart, nowEnd } = hunk;
  while (start < end && nowStart < nowEnd && was[start] === now[nowStart]) {
    start += 1;
    nowStart += 1;
  }
  while (start < end && nowStart < nowEnd && was[end - 1] === now[nowEnd - 1]) {
    end -= 1;
    nowEnd -= 1;
  }
  return { start, end, nowStart, nowEnd };
}

/** A digit, or a letter. */
const KINDS = [/\p{N}/u, /\p{L}/u];

/** Whether two characters are both digits or both letters, so that one runs on from the other. */
const runsOn = (one: string | undefined, other: string | undefined) =>
  one !== undefined &&
  other !== undefined &&
  KINDS.some((kind) => kind.test(one) && kind.test(other));

/**
 * Whether a stretch that differs touches the words of a placeholder: it changes some of them, or
 * it puts in letters at their edge that run on from them, such as a digit beside a number. Then
 * where the value ends can't be told, so "1th" to "10th" touches the value of "<$n>th".
 */
function touches(was: string, now: string, hunk: WordHunk, place: TextEdit): boolean {
  if (holds(hunk, place)) {
    return true;
  }
  const putIn = hunk.nowEnd > hunk.nowStart;
  return (
    putIn &&
    ((hunk.start === place.end && runsOn(was[place.end - 1], now[hunk.nowStart])) ||
      (hunk.end === place.start && runsOn(now[hunk.nowEnd - 1], was[place.start])))
  );
}

/**
 * Where the placeholders' words of an old text are in a new one, or none where a change touched
 * them, such as a word or a note that came inside them. A word glued to the words changes on its
 * own, where its new letters don't run on from them.
 */
export function keptIn(
  was: string,
  now: string,
  kept: readonly TextEdit[],
): TextEdit[] | undefined {
  const hunks = alignWords(was, now).map((hunk) => narrowed(was, now, hunk));
  if (kept.some((place) => hunks.some((hunk) => touches(was, now, hunk, place)))) {
    return undefined;
  }
  return kept.map(({ start, end, text }) => {
    const at = nowAt(hunks, start);
    return { start: at, end: at + end - start, text };
  });
}
