/**
 * The lines of some old texts that stand whole in the new ones, each with its line now. A paragraph
 * that a person moves takes its comments with it, whatever else holds the same words.
 */
import type { HeldLine } from './comment-texts.ts';

/** The places of some lines, by their text. A line with no words is none. */
function byText(lines: readonly HeldLine[], isPaired: (at: number) => boolean) {
  const places = lines.flatMap(({ text }, at) => (text.trim() === '' || isPaired(at) ? [] : [at]));
  return Map.groupBy(places, (at) => lines[at]!.text);
}

/**
 * The place now of each old line that stands whole in the new texts, by its place. A line pairs in its
 * own text first. Lines that read the same are one as good as the other, so they pair in order. Where
 * their number differs between texts, the pair is not sure, so there is none.
 *
 * @param old - The old lines.
 * @param now - The new lines.
 * @param known - The pairs that a link shows already.
 */
export function pairedLines(
  old: readonly HeldLine[],
  now: readonly HeldLine[],
  known: ReadonlyMap<number, number>,
): Map<number, number> {
  const pairs = new Map(known);
  const taken = new Set(known.values());
  const pair = (from: number, to: number) => {
    pairs.set(from, to);
    taken.add(to);
  };
  const own = byText(now, (at) => taken.has(at));
  for (const [text, froms] of byText(old, (at) => pairs.has(at))) {
    for (const from of froms) {
      const to = own
        .get(text)
        ?.find((at) => !taken.has(at) && now[at]!.holder === old[from]!.holder);
      if (to !== undefined) {
        pair(from, to);
      }
    }
  }
  const left = byText(now, (at) => taken.has(at));
  for (const [text, froms] of byText(old, (at) => pairs.has(at))) {
    const tos = left.get(text) ?? [];
    if (tos.length === froms.length) {
      froms.forEach((from, at) => pair(from, tos[at]!));
    }
  }
  return pairs;
}

/** The open lines around a line of a text: how many are on each side, and the paired ones at their ends. */
function runAt(lines: readonly HeldLine[], at: number, isPaired: (at: number) => boolean) {
  const { holder } = lines[at]!;
  const isOpen = (line: number) => lines[line]?.holder === holder && !isPaired(line);
  const count = (step: number) => {
    let [line, open] = [at + step, 0];
    while (isOpen(line)) {
      open += lines[line]!.text.trim() === '' ? 0 : 1;
      line += step;
    }
    return { open, end: lines[line]?.holder === holder ? line : undefined };
  };
  return { before: count(-1), after: count(1) };
}

/**
 * How a new line can be an old one that a person edited in its place. `one`: as many lines as before
 * are open between the same two lines of one text, and the two are in the same order. `some`: more
 * lines are open there now, as after a split, and the order allows it.
 */
export type InPlace = 'one' | 'some' | undefined;

/**
 * Tells how a new line can be an old one, edited in its place.
 *
 * @param old - The old lines.
 * @param now - The new lines.
 * @param pairs - The place now of each old line that stands whole.
 */
export function inPlace(
  old: readonly HeldLine[],
  now: readonly HeldLine[],
  pairs: ReadonlyMap<number, number>,
): (from: number, to: number) => InPlace {
  const paired = new Set(pairs.values());
  const nowAt = (line: number | undefined) => (line === undefined ? undefined : pairs.get(line));
  return (from, to) => {
    const was = runAt(old, from, (at) => pairs.has(at));
    const is = runAt(now, to, (at) => paired.has(at));
    const isSameRun =
      old[from]!.holder === now[to]!.holder &&
      nowAt(was.before.end) === is.before.end &&
      nowAt(was.after.end) === is.after.end;
    const [more, moreAfter] = [is.before.open - was.before.open, is.after.open - was.after.open];
    if (!isSameRun || more < 0 || moreAfter < 0) {
      return undefined;
    }
    return more + moreAfter === 0 ? 'one' : 'some';
  };
}
