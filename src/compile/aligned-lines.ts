/**
 * Which line of a file each line of its compile is now. The compile's own lines say which item each
 * is of, so the lines of the file go by their places, and not by a search for their words.
 */
import { GAPS, HASHES, withoutNumbers } from './placed-lines.ts';
import type { FileLine, PlacedLine } from './placed-lines.ts';

/**
 * What became of a line of the compile:
 *
 * - `same` - the file has it.
 * - `changed` - the file has other words in its place.
 * - `gone` - the file lacks it.
 * - `came` - the file has a line that the compile lacks.
 * - `absent` - its item is not in the file at all.
 */
export type LineStep =
  | { kind: 'same'; was: number; now: number }
  | { kind: 'changed'; was: number; now: number }
  | { kind: 'gone' | 'absent'; was: number }
  | { kind: 'came'; now: number };

/**
 * What each step costs. A line that went and one that came cost more than a line that changed. The start of a
 * section and a line break say where a section is, so they cost more than other lines.
 */
const COST = {
  line: 2048,
  changed: 3072,
  lineBreak: 3072,
  emptyLines: 1024,
  heading: 8192,
  place: 1,
};

/** What a line that changed costs less for each part of its words that stayed. */
const ALIKE = 1024;

/** A word, without the marks of Markdown. */
const WORD = /[\p{L}\p{N}]+/gu;

/** The words of a line, in small letters. */
const wordsOf = (line: string): string[] => line.toLowerCase().match(WORD) ?? [];

/** How much of the words of two lines is the same, from 0 to 1. */
export function likeness(one: string, other: string): number {
  const [words, others] = [wordsOf(one), wordsOf(other)];
  const left = new Set(others);
  const shared = words.filter((word) => left.delete(word)).length;
  return shared === 0 ? 0 : (2 * shared) / (words.length + others.length);
}

/** The words of a line by their numbers, each once, and how many the line has. */
interface LineWords {
  numbers: readonly number[];
  count: number;
  /** What the layout writes before the text in a line of the compile, or a line of the file, with no numbers. */
  alike: string;
}

/** The words of the lines of both texts in a part, each line split once. */
interface TextsWords {
  was: readonly LineWords[];
  now: readonly LineWords[];
  /** How many words there are. */
  size: number;
}

/** The words of some lines of both texts, where each word has the same number in all of them. */
function wordsIn(was: readonly PlacedLine[], now: readonly FileLine[]): TextsWords {
  const numbers = new Map<string, number>();
  const numberOf = (word: string) => {
    const number = numbers.get(word) ?? numbers.size;
    numbers.set(word, number);
    return number;
  };
  const read = (words: string, alike: string): LineWords => {
    const all = wordsOf(words).map(numberOf);
    return { numbers: [...new Set(all)], count: all.length, alike: withoutNumbers(alike) };
  };
  const old = was.map(({ words, before }) => read(words, before));
  const next = now.map(({ words }) => read(words, words));
  return { was: old, now: next, size: numbers.size };
}

/**
 * What a line costs that changed, as `likeness` says it of the words of both lines.
 *
 * @param was - The words of the line in the compile.
 * @param now - The words of the line in the file.
 * @param lastIn - The last line of the compile that has each word. It is `line` for the words of `was`.
 * @param line - The line of the compile.
 */
function changedCost(was: LineWords, now: LineWords, lastIn: Int32Array, line: number): number {
  let shared = 0;
  for (const word of now.numbers) {
    shared += lastIn[word] === line ? 1 : 0;
  }
  const alike = shared === 0 ? 0 : (2 * shared) / (was.count + now.count);
  return COST.changed - Math.round(ALIKE * alike);
}

/** Which lines of both texts start a section: a heading, or what a layout writes before its text. */
interface Starts {
  was: readonly boolean[];
  now: readonly boolean[];
}

/** The lines that start a section, by the words of the compile's layouts. */
function startsOf(was: readonly PlacedLine[], now: readonly FileLine[]): Starts {
  const isFirst = (at: number) => was[at]!.section !== was[at - 1]?.section;
  const layouts = was.map(({ layout }, at) => (isFirst(at) ? layout.trimEnd() : ''));
  const starts = layouts.filter((layout) => layout !== '').map(withoutNumbers);
  const prefixes = [...new Set(starts)];
  return {
    was: was.map(({ words }, at) => HASHES.test(words) || layouts[at] !== ''),
    now: now.map(({ words }) => {
      const alike = prefixes.length === 0 ? words : withoutNumbers(words);
      return HASHES.test(words) || prefixes.some((prefix) => alike.startsWith(prefix));
    }),
  };
}

/** What a line costs that went. */
function lineCost({ isBreak, words }: FileLine, isStart: boolean): number {
  if (isBreak) {
    return words === GAPS.lineBreak ? COST.lineBreak : COST.emptyLines;
  }
  return isStart ? COST.heading : COST.line;
}

/** What a line costs that came between two others. A gap costs nothing between two sections. */
function cameCost(
  line: FileLine,
  isStart: boolean,
  { above, below }: { above: PlacedLine | undefined; below: PlacedLine | undefined },
): number {
  if (!line.isBreak || line.words === GAPS.lineBreak) {
    return isBorder(above, below) && line.isBreak ? 0 : lineCost(line, isStart);
  }
  return isBorder(above, below) ? 0 : COST.line;
}

/** Whether two lines side by side are of two sections. */
const isBorder = (above: PlacedLine | undefined, below: PlacedLine | undefined): boolean =>
  above !== undefined && below !== undefined && above.section !== below.section;

/** Past what any path costs. */
const NO_PATH = 2 ** 30;

/** The steps, as the table of the paths holds them. */
const [SAME, CHANGED, GONE, CAME, ABSENT] = [0, 1, 2, 3, 4] as const;

/**
 * Whether a line of the file has what the layout writes around the text of a line of the compile. A number
 * before the text goes by the place of the item, so it can be another one.
 */
function fitsAround(
  { isOwn, before, after }: PlacedLine,
  { words }: FileLine,
  was: LineWords,
  now: LineWords,
): boolean {
  return (
    isOwn &&
    words.length >= before.length + after.length &&
    words.endsWith(after) &&
    (words.startsWith(before) || now.alike.startsWith(was.alike))
  );
}

/** Some lines of the compile, and some of the file. */
interface Part {
  was: { from: number; to: number };
  now: { from: number; to: number };
}

/** Where a stretch of lines starts that can be absent from the file as a whole, by the line after it. */
function absentRuns(
  was: readonly PlacedLine[],
  canLack: ReadonlySet<string>,
): Map<number, number[]> {
  const runs = new Map<number, number[]>();
  const lacks = (line: PlacedLine | undefined) =>
    line?.item !== undefined && canLack.has(line.item);
  let from = 0;
  for (let at = 1; at <= was.length; at += 1) {
    if (at < was.length && was[at]!.section === was[from]!.section) {
      continue;
    }
    if (lacks(was[from])) {
      // The line break above the item goes with it. At the start, the one below it does.
      const isFirst = from === 0 && was[at]?.isBetween === true;
      if (!isFirst || lacks(was[at + 1])) {
        runs.set(at, [was[from - 1]?.isBetween ? from - 1 : from]);
      }
      if (isFirst) {
        runs.set(at + 1, [0]);
      }
    }
    from = at;
  }
  return runs;
}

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
function anchorsOf(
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

/** The steps of one part, with the fewest changed lines, and then with the fewest places that change. */
function partSteps(
  was: readonly PlacedLine[],
  now: readonly FileLine[],
  { was: { from, to }, now: { from: first, to: last } }: Part,
  runs: ReadonlyMap<number, readonly number[]>,
  isStart: Starts,
): LineStep[] {
  const [rows, width] = [to - from, last - first + 1];
  if (rows === 0 && width === 1) {
    return [];
  }
  const words = wordsIn(was.slice(from, to), now.slice(first, last));
  // Two states for each place: after a line that the file has as it was, and after a change.
  const size = width * 2;
  const step = new Uint8Array((rows + 1) * size);
  const held = new Map<number, Int32Array>();
  const starts = new Set([...runs].flatMap(([end, all]) => (end > from && end <= to ? all : [])));
  const lastIn = new Int32Array(words.size).fill(-1);
  let above = new Int32Array(0);
  for (let i = 0; i <= rows; i += 1) {
    const isOldStart = isStart.was[from + i - 1] ?? false;
    const between = { above: was[from + i - 1], below: was[from + i] };
    const row = new Int32Array(size).fill(NO_PATH);
    const line = was[from + i - 1];
    words.was[i - 1]?.numbers.forEach((word) => (lastIn[word] = i));
    for (let j = 0; j < width; j += 1) {
      const here = now[first + j - 1];
      const put = (state: number, cost: number, kind: number, by: number) => {
        if (cost < row[j * 2 + state]!) {
          row[j * 2 + state] = cost;
          step[i * size + j * 2 + state] = kind * 2 + by;
        }
      };
      if (i === 0 && j === 0) {
        row[0] = 0;
      }
      const isNewStart = isStart.now[first + j - 1] ?? false;
      const came = here === undefined ? 0 : cameCost(here, isNewStart, between);
      for (const by of [0, 1]) {
        const opens = by === 0 ? COST.place : 0;
        // Of two ways that cost the same, a line that came goes below the one that changed, and above
        // those that went.
        if (i > 0) {
          put(1, above[j * 2 + by]! + lineCost(line!, isOldStart) + opens, GONE, by);
        }
        if (j > 0) {
          put(1, row[(j - 1) * 2 + by]! + came + opens, CAME, by);
        }
        if (i > 0 && j > 0) {
          const cost = above[(j - 1) * 2 + by]!;
          if (line!.words === here!.words) {
            put(0, cost, SAME, by);
          } else if (
            !line!.isBreak &&
            !here!.isBreak &&
            (isOldStart === isNewStart || (!isOldStart && !HASHES.test(here!.words))) &&
            fitsAround(line!, here!, words.was[i - 1]!, words.now[j - 1]!)
          ) {
            const pair = [words.was[i - 1]!, words.now[j - 1]!] as const;
            const change = changedCost(...pair, lastIn, i);
            // A line that only starts as a layout does, such as one of a list, keeps some words.
            if (isOldStart === isNewStart || change < COST.changed) {
              put(1, cost + change + opens, CHANGED, by);
            }
          }
        }
      }
      for (const [nth, start] of (runs.get(from + i) ?? []).entries()) {
        // No line of such a stretch parts two parts, so the stretch starts in this one.
        const before = held.get(start)!;
        for (const by of [0, 1]) {
          put(by, before[j * 2 + by]!, ABSENT + nth, by);
        }
      }
    }
    if (starts.has(from + i)) {
      held.set(from + i, row);
    }
    above = row;
  }
  return pathBack({ was: { from, to }, now: { from: first, to: last } }, step, above, runs);
}

/** The steps of the path that costs the least, from the table of a part. */
function pathBack(
  { was: { from, to }, now: { from: first, to: last } }: Part,
  step: Uint8Array,
  end: Int32Array,
  runs: ReadonlyMap<number, readonly number[]>,
): LineStep[] {
  const size = (last - first + 1) * 2;
  let [i, j] = [to - from, last - first];
  let state = end[j * 2]! <= end[j * 2 + 1]! ? 0 : 1;
  const steps: LineStep[] = [];
  while (i > 0 || j > 0) {
    const held = step[i * size + j * 2 + state]!;
    const kind = held >> 1;
    state = held & 1;
    const [at, place] = [from + i - 1, first + j - 1];
    if (kind >= ABSENT) {
      const start = runs.get(from + i)![kind - ABSENT]!;
      for (let was = at; was >= start; was -= 1) {
        steps.push({ kind: 'absent', was });
      }
      i = start - from;
      continue;
    }
    if (kind === CAME) {
      steps.push({ kind: 'came', now: place });
    } else if (kind === GONE) {
      steps.push({ kind: 'gone', was: at });
    } else {
      steps.push({ kind: kind === SAME ? 'same' : 'changed', was: at, now: place });
    }
    i -= kind === CAME ? 0 : 1;
    j -= kind === GONE ? 0 : 1;
  }
  return steps.toReversed();
}

/**
 * The steps where lines that came start at the start of a section, if they can. A line above them that
 * is the same as the last of them can be one of them, and the last one the line that was there.
 */
function fromStarts(
  steps: readonly LineStep[],
  was: readonly PlacedLine[],
  now: readonly FileLine[],
): LineStep[] {
  const moved = [...steps];
  const cameAt = (at: number) => moved[at]?.kind === 'came';
  for (let first = 1; first < moved.length; first += 1) {
    if (!cameAt(first) || cameAt(first - 1)) {
      continue;
    }
    let end = first;
    while (cameAt(end)) {
      end += 1;
    }
    const slidAt = (up: number) => {
      const [above, last] = [moved[first - up], moved[end - up]];
      const isSlid =
        above?.kind === 'same' &&
        last !== undefined &&
        'now' in last &&
        now[above.now]!.words === now[last.now]!.words &&
        !now[last.now]!.isBreak;
      return isSlid ? above : undefined;
    };
    const stays: Extract<LineStep, { kind: 'same' }>[] = [];
    const isStart = () => {
      const place = stays[0]?.was;
      return place !== undefined && was[place]!.section !== was[place - 1]?.section;
    };
    for (let slid = slidAt(1); slid !== undefined && !isStart(); slid = slidAt(stays.length + 1)) {
      stays.unshift(slid);
    }
    if (isStart()) {
      const from = first - stays.length;
      const start = stays[0]!.now;
      const count = end - first;
      moved.splice(
        from,
        end - from,
        ...Array.from({ length: count }, (_, at): LineStep => ({ kind: 'came', now: start + at })),
        ...stays.map(({ was: each, now: place }): LineStep => ({
          kind: 'same',
          was: each,
          now: place + count,
        })),
      );
    }
    first = end;
  }
  return moved;
}

/**
 * What became of each line of a compile in the file, in order.
 *
 * @param was - The lines of the compile.
 * @param now - The lines of the file.
 * @param canLack - The items, by binder ID, whose whole section the file can lack.
 */
export function alignedLines(
  was: readonly PlacedLine[],
  now: readonly FileLine[],
  canLack: ReadonlySet<string> = new Set(),
): LineStep[] {
  const runs = absentRuns(was, canLack);
  const isStart = startsOf(was, now);
  const steps: LineStep[] = [];
  let [from, first] = [0, 0];
  for (const [at, place] of [...anchorsOf(was, now, canLack), [was.length, now.length]] as const) {
    steps.push(
      ...partSteps(
        was,
        now,
        { was: { from, to: at }, now: { from: first, to: place } },
        runs,
        isStart,
      ),
    );
    if (at < was.length) {
      steps.push({ kind: 'same', was: at, now: place });
    }
    [from, first] = [at + 1, place + 1];
  }
  return fromStarts(steps, was, now);
}
