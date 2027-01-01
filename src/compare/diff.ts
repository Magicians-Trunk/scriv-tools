/**
 * The fewest rounds that the search for where a stretch's shortest way crosses its middle makes
 * before it stops, and splits the stretch at the furthest place it reached instead. Git's xdiff
 * names it `XDL_MAX_COST_MIN`, in `xdiff/xdiff.h`.
 */
const LEAST_ROUNDS = 256;

/**
 * How many diagonals git's xdiff counts beyond the lines of both lists, as `ndiags` in
 * `xdl_do_diff` of `xdiff/xdiffi.c`.
 */
const MORE_DIAGONALS = 3;

/**
 * Where `trimmed`, the diagonals that ran off an edge, holds the backward search's high end. The
 * forward search's ends are at 0 and 1, and the backward search's at 2 and 3.
 */
const BACKWARD_HIGH = 3;

/** A run of elements that match: from `a` in the first list and `b` in the second, `length` long. */
export interface Match {
  /** Where the run starts in the first list. */
  a: number;
  /** Where the run starts in the second list. */
  b: number;
  /** How many elements the run holds. */
  length: number;
}

/** Two lists to compare, each element tested by `equal`. */
interface Lists<T> {
  a: ArrayLike<T>;
  b: ArrayLike<T>;
  equal: (first: T, second: T) => boolean;
}

/**
 * How many rounds the search in each stretch makes before it stops, for lists `length` long in
 * all once their shared start and end are trimmed: about the square root of the number of
 * diagonals, as a power of two, and at least `LEAST_ROUNDS`. Git's xdiff works it out as `mxcost`
 * in `xdl_do_diff` of `xdiff/xdiffi.c`, with `xdl_bogosqrt` of `xdiff/xutils.c`, from the lengths
 * that `xdl_trim_ends` leaves. xdiff's `xdl_cleanup_records` then also leaves out lines that the
 * other list doesn't hold, which this code doesn't, so it can count more lines than git.
 */
function roundsFor(length: number): number {
  let root = 1;
  for (let left = length + MORE_DIAGONALS; left > 0; left >>= 2) {
    root <<= 1;
  }
  return Math.max(root, LEAST_ROUNDS);
}

/**
 * Where a shortest way from one stretch of the lists to the other crosses its middle, by Myers'
 * search from both ends at once: a place in each list that splits the stretch in two. When the
 * search takes more than `rounds` rounds, as for long stretches that differ throughout, it is the
 * furthest place either search reached from its own end, as git's `xdl_split` does. That way may
 * not be shortest, but each half is smaller than the stretch. `xdl_split` also stops early at a
 * long run of matches, by `XDL_HEUR_MIN_COST` and `XDL_SNAKE_CNT`. This search has no such stop.
 */
function middle<T>(
  { a, b, equal }: Lists<T>,
  [aFrom, aTo, bFrom, bTo]: [number, number, number, number],
  rounds: number,
): [number, number] {
  const rows = aTo - aFrom;
  const columns = bTo - bFrom;
  const most = Math.ceil((rows + columns) / 2);
  const forward = new Int32Array(2 * most + 2).fill(-1);
  const backward = new Int32Array(2 * most + 2).fill(-1);
  forward[most + 1] = 0;
  backward[most + 1] = 0;
  const delta = rows - columns;
  const odd = delta % 2 !== 0;
  const ahead = (x: number, y: number) => equal(a[aFrom + x]!, b[bFrom + y]!);
  const behind = (x: number, y: number) => equal(a[aTo - x - 1]!, b[bTo - y - 1]!);
  // Diagonals that ran off an edge, at each end of the range searched from each side.
  const trimmed = [0, 0, 0, 0];
  // The place furthest from its own end that either search reached, and how far that is.
  let furthest: [number, number] = [aFrom, bFrom];
  let furthestSteps = 0;
  // Round 0 only sets out, since the stretch starts and ends with a change. Rounds 1 to `rounds`
  // each cost one more change, as `xdl_split`'s do. Both searches leave their ends by the second
  // round, so `furthest` lies inside the stretch.
  for (let d = 0; d <= rounds; d += 1) {
    for (const back of [false, true]) {
      const reached = back ? backward : forward;
      const other = back ? forward : backward;
      const same = back ? behind : ahead;
      for (
        let k = -d + trimmed[back ? 2 : 0]!;
        k <= d - trimmed[back ? BACKWARD_HIGH : 1]!;
        k += 2
      ) {
        const at = most + k;
        let x =
          k === -d || (k !== d && reached[at - 1]! < reached[at + 1]!)
            ? reached[at + 1]!
            : reached[at - 1]! + 1;
        let y = x - k;
        while (x < rows && y < columns && same(x, y)) {
          [x, y] = [x + 1, y + 1];
        }
        reached[at] = x;
        if (x > rows) {
          trimmed[back ? BACKWARD_HIGH : 1]! += 2;
        } else if (y > columns) {
          trimmed[back ? 2 : 0]! += 2;
        } else if (x + y > furthestSteps) {
          furthestSteps = x + y;
          furthest = back ? [aTo - x, bTo - y] : [aFrom + x, bFrom + y];
        }
        if (x <= rows && y <= columns && odd !== back) {
          const facing = most + delta - k;
          if (facing < 0 || facing >= other.length || other[facing] === -1) {
            continue;
          }
          const front = back ? other[facing]! : x;
          const meets = back ? rows - x : rows - other[facing]!;
          if (front >= meets) {
            return [aFrom + front, bFrom + front - (back ? delta - k : k)];
          }
        }
      }
    }
  }
  return furthest;
}

/**
 * The longest run of elements the two lists have in common, in order, as runs that match: what
 * they start and end with, then, by Myers' difference algorithm, the longest common run of what
 * is between them. Its time grows with the lists' lengths times how much they differ, and its
 * memory only with their lengths, so two long lists with a few changes compare quickly. A long
 * stretch that differs throughout is split where the search stopped, as git does, so the runs
 * found there may not be the longest.
 *
 * @param a - The first list.
 * @param b - The second list.
 * @param equal - Whether two elements match. `Object.is` by default.
 * @returns The runs that match, in order.
 */
export function matches<T>(
  a: ArrayLike<T>,
  b: ArrayLike<T>,
  equal: (first: T, second: T) => boolean = Object.is,
): Match[] {
  const lists: Lists<T> = { a, b, equal };
  // Set by the first search, from the lengths that the first trim leaves.
  let rounds: number | undefined;
  const found: Match[] = [];
  const add = (first: number, second: number) => {
    const last = found.at(-1);
    if (last && last.a + last.length === first && last.b + last.length === second) {
      last.length += 1;
    } else {
      found.push({ a: first, b: second, length: 1 });
    }
  };
  const between = (aFrom: number, aTo: number, bFrom: number, bTo: number) => {
    while (aFrom < aTo && bFrom < bTo && equal(a[aFrom]!, b[bFrom]!)) {
      add(aFrom, bFrom);
      [aFrom, bFrom] = [aFrom + 1, bFrom + 1];
    }
    let after = 0;
    while (
      aTo - after > aFrom &&
      bTo - after > bFrom &&
      equal(a[aTo - after - 1]!, b[bTo - after - 1]!)
    ) {
      after += 1;
    }
    if (aTo - after > aFrom && bTo - after > bFrom) {
      rounds ??= roundsFor(aTo - after - aFrom + (bTo - after - bFrom));
      const split = middle(lists, [aFrom, aTo - after, bFrom, bTo - after], rounds);
      between(aFrom, split[0], bFrom, split[1]);
      between(split[0], aTo - after, split[1], bTo - after);
    }
    for (let at = after; at > 0; at -= 1) {
      add(aTo - at, bTo - at);
    }
  };
  between(0, a.length, 0, b.length);
  return found;
}
