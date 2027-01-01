/**
 * The comparison of a list with its old version beside another version of it. A change often fits at
 * more than one place: a sentence added at a paragraph's end reads as well as one that goes in
 * before the last full stop. Two versions that make one change must read it at one place, or a merge
 * makes it twice. So of the shortest ways from the old list to the new one, this one takes a way that
 * makes the other version's changes where that version makes them.
 */
import { matches } from './diff.ts';
import type { Match } from './diff.ts';

/** A stretch that differs: `start` to `end` of the old list, and `nowStart` to `nowEnd` of the new. */
interface Stretch {
  start: number;
  end: number;
  nowStart: number;
  nowEnd: number;
}

/** How many elements a stretch takes away and adds. */
const sizeOf = ({ start, end, nowStart, nowEnd }: Stretch) => end - start + nowEnd - nowStart;

/** The stretches between runs that match, for lists of those lengths. */
function stretchesOf(found: readonly Match[], length: number, nowLength: number): Stretch[] {
  const stretches: Stretch[] = [];
  let a = 0;
  let b = 0;
  for (const match of [...found, { a: length, b: nowLength, length: 0 }]) {
    if (match.a > a || match.b > b) {
      stretches.push({ start: a, end: match.a, nowStart: b, nowEnd: match.b });
    }
    a = match.a + match.length;
    b = match.b + match.length;
  }
  return stretches;
}

/** How many elements came and went between lists of those lengths, by the runs that match. */
const apart = (length: number, nowLength: number, found: readonly Match[]) =>
  length + nowLength - 2 * found.reduce((sum, run) => sum + run.length, 0);

/**
 * The runs from a first list to a third, from those to a list between and those from it. Each run
 * ends where either of the two it comes from ends.
 */
function through(first: readonly Match[], second: readonly Match[]): Match[] {
  const found: Match[] = [];
  let at = 0;
  for (const { a, b, length } of first) {
    while (at < second.length && second[at]!.a + second[at]!.length <= b) {
      at += 1;
    }
    for (let next = at; next < second.length && second[next]!.a < b + length; next += 1) {
      const run = second[next]!;
      const from = Math.max(b, run.a);
      const to = Math.min(b + length, run.a + run.length);
      found.push({ a: a + from - b, b: run.b + from - run.a, length: to - from });
    }
  }
  return found;
}

/**
 * The old list with some of another version's stretches made, the runs from the old list to it, and
 * those from the other version to it that the stretches put in.
 */
function withStretches<T>(was: readonly T[], other: readonly T[], stretches: readonly Stretch[]) {
  const list: T[] = [];
  const kept: Match[] = [];
  const put: Match[] = [];
  let a = 0;
  for (const { start, end, nowStart, nowEnd } of [
    ...stretches,
    { start: was.length, end: was.length, nowStart: 0, nowEnd: 0 },
  ]) {
    if (start > a) {
      kept.push({ a, b: list.length, length: start - a });
    }
    list.push(...was.slice(a, start));
    if (nowEnd > nowStart) {
      put.push({ a: nowStart, b: list.length, length: nowEnd - nowStart });
    }
    list.push(...other.slice(nowStart, nowEnd));
    a = end;
  }
  return { list, kept, put };
}

/**
 * Every place of the old list at which a stretch fits: its own, and, for one that only adds or only
 * takes away, each place that it can slide to and make the same list.
 */
function reachOf<T>(
  was: readonly T[],
  other: readonly T[],
  { start, end, nowStart, nowEnd }: Stretch,
  equal: (first: T, second: T) => boolean,
): { from: number; to: number } {
  if (end > start && nowEnd > nowStart) {
    return { from: start, to: end };
  }
  const [list, first, last] = end > start ? [was, start, end] : [other, nowStart, nowEnd];
  let back = 0;
  while (back < start && back < first && equal(list[first - back - 1]!, list[last - back - 1]!)) {
    back += 1;
  }
  let on = 0;
  while (
    end + on < was.length &&
    last + on < list.length &&
    equal(list[first + on]!, list[last + on]!)
  ) {
    on += 1;
  }
  return { from: start - back, to: end + on };
}

/** The runs of a comparison beside another version. */
export interface Beside {
  /** The runs that match between the old list and the new one, in order. */
  runs: Match[];
  /** The runs that the new list holds of what only the other version has: from `a` there, and `b` in the new list. */
  put: Match[];
}

/**
 * The longest run of elements that two lists have in common, in order, as `matches` gives it, beside
 * another version of the first list. Where that run can go more than one way, it goes the way that
 * makes the changes of the other version at the places where `matches` puts them there.
 *
 * @param was - The old list.
 * @param now - The new list.
 * @param other - Another version of the old list.
 * @param equal - Whether two elements match. `Object.is` by default.
 * @returns The runs that match, and what the new list holds of what the other version puts in.
 */
export function matchesBeside<T>(
  was: readonly T[],
  now: readonly T[],
  other: readonly T[],
  equal: (first: T, second: T) => boolean = Object.is,
): Beside {
  const alone = matches(was, now, equal);
  /** The new list read from the old one with those stretches made, and how far it is from that. */
  const byWayOf = (stretches: readonly Stretch[]) => {
    const { list, kept, put } = withStretches(was, other, stretches);
    const left = matches(list, now, equal);
    return {
      beside: { runs: through(kept, left), put: through(put, left) },
      apart: apart(list.length, now.length, left),
    };
  };
  const none: Beside = { runs: alone, put: [] };
  let nearest = { beside: none, apart: apart(was.length, now.length, alone) };
  const theirs = stretchesOf(matches(was, other, equal), was.length, other.length);
  const size = theirs.reduce((sum, stretch) => sum + sizeOf(stretch), 0);
  const all = byWayOf(theirs);
  if (all.apart + size === nearest.apart) {
    return all.beside;
  }
  // The new list makes some of them alone, so each one is tried where the new list differs. It makes
  // one that brings the lists nearer. At a tie, something else stands there.
  const differing = stretchesOf(alone, was.length, now.length);
  const near = theirs.filter((stretch) => {
    const { from, to } = reachOf(was, other, stretch, equal);
    return differing.some(({ start, end }) => start <= to && from <= end);
  });
  const made: Stretch[] = [];
  for (const stretch of near) {
    const by = byWayOf([...made, stretch]);
    if (by.apart < nearest.apart) {
      nearest = by;
      made.push(stretch);
    }
  }
  return nearest.beside;
}
