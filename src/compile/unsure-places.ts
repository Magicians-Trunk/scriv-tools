/** The lines that went from a file, or that came, where nothing tells which item they are of. */
import type { BlockPlace } from './compiled-changes.ts';
import { isBetween } from './file-sections.ts';
import type { AlignedFile } from './file-sections.ts';
import { likeness } from './aligned-lines.ts';
import type { LineStep } from './aligned-lines.ts';
import { tellingOf } from './placed-lines.ts';
import type { PlacedLine } from './placed-lines.ts';

/** Lines that went from the file, and that more than one item can have lost. */
export interface UnsureLoss {
  /** The places of the first and of the last of them among the lines of the compile. */
  from: number;
  to: number;
  /** Where the lines stand that can be the ones that went, in the compile. */
  was: BlockPlace;
  /** The items that can have lost them, by their binder IDs. */
  items: string[];
  /** The line of the file above them, if there is one. */
  above: number | undefined;
}

/**
 * The lines that went from a file where the lines right beside them, of another item, are the same. Without
 * the one or the other, the file is the same.
 */
export function unsureLosses({ was, steps }: AlignedFile): UnsureLoss[] {
  const same = new Set(steps.flatMap((step) => (step.kind === 'same' ? [step.was] : [])));
  const isSlid = (place: number, other: number) =>
    same.has(place) && was[place]!.words === was[other]!.words;
  const losses: UnsureLoss[] = [];
  for (let at = 0; at < steps.length; at += 1) {
    const step = steps[at]!;
    if (step.kind !== 'gone') {
      continue;
    }
    let count = 1;
    while (steps[at + count]?.kind === 'gone') {
      count += 1;
    }
    const [from, to] = [step.was, step.was + count - 1];
    let [first, last] = [from, to];
    while (isSlid(last + 1, last + 1 - count)) {
      last += 1;
    }
    while (isSlid(first - 1, first - 1 + count)) {
      first -= 1;
    }
    const items = [...new Set(was.slice(first, last + 1).flatMap(({ item }) => item ?? []))];
    if ((first < from || last > to) && items.length > 1) {
      const place = { start: was[first]!.start, end: was[last]!.end };
      const above = steps.slice(0, at).findLast((each) => 'now' in each)?.now;
      losses.push({ from, to, was: place, items, above });
    }
    at += count - 1;
  }
  return losses;
}

/** Lines of a file that can be of more than one item. */
export interface UnsureArrival {
  /** Where the lines stand in the file. */
  now: BlockPlace;
  /** Where the lines of the compile stood that they can be in the place of. */
  was: BlockPlace;
  /** The items that they can be of, by their binder IDs. */
  items: string[];
}

/** The start of a footnote's definition, which stands below every section. */
const DEFINITION = '[^';

/** How many lines each section of a compile has. */
function sectionSizes(was: readonly PlacedLine[]): Map<number, number> {
  const sizes = new Map<number, number>();
  for (const { section, isBreak } of was) {
    sizes.set(section, (sizes.get(section) ?? 0) + (isBreak ? 0 : 1));
  }
  return sizes;
}

/** The steps side by side whose lines the file has otherwise, and the item of the line above them. */
interface Stretch {
  steps: LineStep[];
  above: string | undefined;
}

/**
 * The stretches of steps whose lines the file has otherwise. A line with words of its own line of the
 * compile, and with more of them than of a line that went, ends a stretch, as it says what it is.
 */
function stretchesOf({ was, now, steps }: AlignedFile): Stretch[] {
  const stretches: Stretch[] = [];
  let open: Stretch = { steps: [], above: undefined };
  const isOwn = (
    step: LineStep,
    at: number,
  ): step is Extract<LineStep, { kind: 'same' | 'changed' }> => {
    if (step.kind !== 'changed') {
      return step.kind === 'same';
    }
    const { words } = now[step.now]!;
    const own = likeness(was[step.was]!.words, words);
    const beside = [steps[at - 1], steps[at + 1]].flatMap((each) =>
      each?.kind === 'gone' ? [likeness(was[each.was]!.words, words)] : [],
    );
    return own > 0 && beside.every((other) => other < own);
  };
  for (const [at, step] of steps.entries()) {
    if (!isOwn(step, at)) {
      open.steps.push(step);
      continue;
    }
    stretches.push(open);
    const line = was[step.was]!;
    open = { steps: [], above: isBetween(line) ? undefined : line.item };
  }
  return [...stretches, open];
}

/**
 * The lines that came, or that have other words, where a whole section went or has none of its words. With
 * nothing between that section and the text above it, they can be text of the one or of the other.
 */
export function unsureArrivals(aligned: AlignedFile): UnsureArrival[] {
  const { was, now } = aligned;
  const sizes = sectionSizes(was);
  return stretchesOf(aligned).flatMap(({ steps, above }): UnsureArrival[] => {
    const lines = steps.flatMap((step) =>
      'now' in step && !now[step.now]!.isBreak ? [{ kind: step.kind, line: now[step.now]! }] : [],
    );
    const old = steps.flatMap((step) =>
      'was' in step && !was[step.was]!.isBreak && !was[step.was]!.words.startsWith(DEFINITION)
        ? [{ kind: step.kind, line: was[step.was]! }]
        : [],
    );
    const sections = Map.groupBy(old, ({ line }) => line.section);
    const whole = [...sections].filter(
      ([section, held]) =>
        held.length === sizes.get(section) &&
        held[0]!.line.item !== undefined &&
        held[0]!.line.item !== above &&
        tellingOf(held[0]!.line) === 'nothing',
    );
    const went = whole.filter(([, held]) => held.every(({ kind }) => kind === 'gone'));
    const isMore = above !== undefined && lines.some(({ kind }) => kind === 'came');
    const isOther =
      went.length > 0 && lines.some(({ kind }) => kind === 'changed' || above !== undefined);
    if (whole.length === 0 || lines.length === 0 || (!isMore && !isOther)) {
      return [];
    }
    const items = [above, ...old.map(({ line }) => line.item)].flatMap((item) => item ?? []);
    return [
      {
        now: { start: lines[0]!.line.start, end: lines.at(-1)!.line.end },
        was: { start: old[0]!.line.start, end: old.at(-1)!.line.end },
        items: [...new Set(items)],
      },
    ];
  });
}
