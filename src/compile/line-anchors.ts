/** The lines that a compile and its file both have once, which the alignment of the other lines goes by. */
import type { FileLine, PlacedLine } from './placed-lines.ts';

/** The words of the lines above and below each line of a text, of those that are `counted`. */
function besideLines(
  lines: readonly FileLine[],
  counted: (at: number) => boolean,
): (at: number) => [string, string] {
  const words = lines.flatMap(({ isBreak }, at) => (isBreak || !counted(at) ? [] : [at]));
  const nth = new Map(words.map((at, index) => [at, index]));
  const wordsAt = (index: number) => (words[index] === undefined ? '' : lines[words[index]]!.words);
  return (at) => [wordsAt(nth.get(at)! - 1), wordsAt(nth.get(at)! + 1)];
}

/** The place of each line that a text has once, by its words. One that it has twice has the place -1. */
function soleLines(lines: readonly FileLine[]): Map<string, number> {
  const places = new Map<string, number>();
  for (const [place, { words, isBreak }] of lines.entries()) {
    if (!isBreak) {
      places.set(words, places.has(words) ? -1 : place);
    }
  }
  return places;
}

/**
 * The lines that both texts have once, in the same order, which the alignment goes by. Each has the same
 * line above it or below it in both. A line of an item that the file can lack says nothing so.
 */
export function anchorsOf(
  was: readonly PlacedLine[],
  now: readonly FileLine[],
  canLack: ReadonlySet<string>,
): [number, number][] {
  const there = soleLines(now);
  const isLacked = (at: number) => {
    const { item } = was[at]!;
    return item !== undefined && canLack.has(item);
  };
  const aroundWas = besideLines(was, (at) => !isLacked(at));
  const aroundNow = besideLines(now, () => true);
  const isBeside = (at: number, place: number) => {
    const [one, other] = [aroundWas(at), aroundNow(place)];
    return one[0] === other[0] || one[1] === other[1];
  };
  const pairs = [...soleLines(was)].flatMap(([words, at]): [number, number][] => {
    const place = there.get(words) ?? -1;
    return at < 0 || place < 0 || isLacked(at) || !isBeside(at, place) ? [] : [[at, place]];
  });
  return inOrder(pairs.toSorted(([a], [b]) => a - b));
}

/** The most pairs that are in the same order in both texts. */
function inOrder(pairs: readonly [number, number][]): [number, number][] {
  const ends: number[] = [];
  const before: number[] = [];
  for (const [at, [, now]] of pairs.entries()) {
    let [low, high] = [0, ends.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (pairs[ends[middle]!]![1] < now) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    before.push(low === 0 ? -1 : ends[low - 1]!);
    ends[low] = at;
  }
  const kept: [number, number][] = [];
  for (let at = ends.at(-1) ?? -1; at >= 0; at = before[at]!) {
    kept.unshift(pairs[at]!);
  }
  return kept;
}
