/**
 * The lines of a file that can be of an item that the compile leaves out, or of the item beside it. The
 * compile says where such an item stands. Where nothing of the format stands between the two, no one
 * can tell new text of the one from other words of the other.
 */
import { isBetween } from '../compile/file-sections.ts';
import { likeness } from '../compile/aligned-lines.ts';
import type { LineStep } from '../compile/aligned-lines.ts';
import type { AlignedFile } from '../compile/file-sections.ts';
import { HASHES, tellingOf } from '../compile/placed-lines.ts';
import type { PlacedLine } from '../compile/placed-lines.ts';

export const withoutHashes = (words: string) => words.replace(HASHES, '');

/** The first line of each item of a compiled file. */
function firstLines(was: readonly PlacedLine[]): Map<string, PlacedLine> {
  const first = new Map<string, PlacedLine>();
  for (const line of was) {
    if (line.item !== undefined && !line.isBreak && !first.has(line.item)) {
      first.set(line.item, line);
    }
  }
  return first;
}

/** Lines of the file side by side that the compile lacks, or has other words for. */
interface Beside {
  came: number[];
  changed: { was: number; now: number }[];
}

/**
 * The lines that differ right beside a step, up to the next line of an item that is the same. A line that
 * is the same as one of `own` can be that one.
 */
function besideStep(
  { was, now, steps }: AlignedFile,
  at: number,
  by: 1 | -1,
  own: ReadonlySet<string>,
): Beside {
  const beside: Beside = { came: [], changed: [] };
  for (let next = at + by; next >= 0 && next < steps.length; next += by) {
    const step = steps[next]!;
    if (step.kind === 'same' && !isBetween(was[step.was]!) && !own.has(was[step.was]!.words)) {
      break;
    }
    if (step.kind === 'came') {
      beside.came.push(step.now);
    } else if (step.kind === 'changed') {
      beside.changed.push(step);
      if (likeness(was[step.was]!.words, now[step.now]!.words) > 0) {
        break;
      }
    }
  }
  return beside;
}

/** What of a file can be of more than one item, each line with the items that the compile leaves out. */
export interface Unsure {
  /** The lines that stay out. */
  out: Map<number, Set<string>>;
  /** The lines that come in, as the change to a line beside the place of such an item. */
  near: Map<number, Set<string>>;
  /** The lines with the words that the layout of such an item writes, which are in its place. */
  own: Map<number, string>;
  /** The lines with the title of such an item, whose layout writes none now. */
  titles: Set<number>;
}

/** Puts an item in the set of a line. */
function add(lines: Map<number, Set<string>>, line: number, item: string): void {
  lines.set(line, (lines.get(line) ?? new Set()).add(item));
}

/** Takes the lines beside the place of an item that the file has no line of. */
function takeAbsent(
  aligned: AlignedFile,
  unsure: Unsure,
  { item, first, sides }: { item: string; first: PlacedLine; sides: readonly Beside[] },
): void {
  const { was, now } = aligned;
  const telling = tellingOf(first);
  const own = was.filter((line) => line.item === item && !line.isBreak);
  if (telling === 'heading') {
    return;
  }
  const isBeside = sides.some(({ came }) => came.some((line) => !now[line]!.isBreak));
  for (const { came, changed } of sides) {
    const lines = came.toSorted((a, b) => a - b).filter((line) => !now[line]!.isBreak);
    // Text below a heading that came is a new section. Where other new text stands above the heading, the
    // section stays out with it, since that text has no other place once the section is in.
    const isHeaded = lines.slice(0, 1).some((line) => HASHES.test(now[line]!.words));
    const from =
      telling === 'nothing'
        ? Number(isHeaded) * lines.length
        : lines.findIndex((line) => now[line]!.words.startsWith(first.layout));
    for (const line of from < 0 ? [] : lines.slice(from)) {
      if (telling === 'nothing') {
        add(unsure.out, line, item);
      } else {
        unsure.own.set(line, item);
      }
    }
    for (const step of changed) {
      const { words } = now[step.now]!;
      if (likeness(was[step.was]!.words, words) > 0) {
        continue;
      }
      // Beside new text, a line that changed can be the new one, and the new one the change.
      const isLike = own.some((line) => likeness(line.words, words) > 0);
      const isMixed = telling === 'nothing' && (isBeside || isLike);
      add(isMixed ? unsure.out : unsure.near, step.now, item);
    }
  }
}

/** Whether a step is a line break between two sections that the file has no more. */
const isGap = (was: readonly PlacedLine[], step: LineStep): boolean =>
  step.kind === 'gone' && isBetween(was[step.was]!);

/** Takes the lines right above the first line of an item, where nothing stands between. */
function takeAbove(
  { was, now, steps }: AlignedFile,
  unsure: Unsure,
  { item, first, at, title }: { item: string; first: PlacedLine; at: number; title?: string },
): void {
  if (tellingOf(first) !== 'nothing') {
    return;
  }
  const above = steps.slice(0, at).toReversed();
  const [next] = above;
  // Of two line breaks around new lines, each can be the one between the two sections.
  const isPastBreak = next?.kind === 'same' && isBetween(was[next.was]!);
  const came = isPastBreak ? above.slice(1) : above;
  const end = came.findIndex((step) => step.kind !== 'came' && !isGap(was, step));
  const beside = came.slice(0, end < 0 ? undefined : end);
  const top = beside.findLastIndex((step) => 'now' in step && now[step.now]!.isBreak);
  const lines = beside
    .slice(0, isPastBreak ? Math.max(top, 0) : undefined)
    .flatMap((step) => ('now' in step && !now[step.now]!.isBreak ? [step.now] : []));
  const [lowest] = lines;
  // A file has the title that an older layout wrote, where the layout writes none now.
  if (
    lowest !== undefined &&
    HASHES.test(now[lowest]!.words) &&
    withoutHashes(now[lowest]!.words) === title
  ) {
    unsure.titles.add(lowest);
    return;
  }
  lines.forEach((line) => add(unsure.out, line, item));
}

/** Takes the lines of a new section below the text of an item, from its heading on. */
function takeNewSection({ was, now, steps }: AlignedFile, unsure: Unsure, item: string): void {
  const last = steps.findLastIndex((step) => 'was' in step && was[step.was]!.item === item);
  const below = steps.slice(last + 1);
  const end = below.findIndex((step) => step.kind !== 'came' && !isGap(was, step));
  const lines = below
    .slice(0, end < 0 ? undefined : end)
    .flatMap((step) => (step.kind === 'came' && !now[step.now]!.isBreak ? [step.now] : []));
  const from = lines.findIndex((line) => HASHES.test(now[line]!.words));
  (from < 0 ? [] : lines.slice(from)).forEach((line) => add(unsure.out, line, item));
}

/**
 * The lines at an end of a section that can be of an item with no place: those that the compile lacks, and
 * beside them those with other words than the compile's.
 */
function edgeLines({ was, now, steps }: AlignedFile): number[] {
  const there = steps.filter(({ kind }) => kind !== 'absent');
  const isOther = (
    step: LineStep | undefined,
  ): step is Extract<LineStep, { kind: 'came' | 'changed' }> =>
    step?.kind === 'came' ||
    (step?.kind === 'changed' && likeness(was[step.was]!.words, now[step.now]!.words) === 0);
  const lines: number[] = [];
  for (let at = 0; at < there.length; at += 1) {
    let end = at;
    while (isOther(there[end])) {
      end += 1;
    }
    const run = there.slice(at, end).filter(isOther);
    const sections = [there[at - 1], there[end]].map((step) =>
      step === undefined || step.kind === 'came' ? undefined : was[step.was]!.section,
    );
    if (sections[0] !== sections[1] && run.some(({ kind }) => kind === 'came')) {
      const words = run.map((step) => step.now);
      lines.push(...words.filter((line) => !now[line]!.isBreak));
    }
    at = end;
  }
  return lines;
}

/**
 * The lines of a file that can be of an item that the compile leaves out, or of one beside it.
 *
 * @param aligned - The file beside the compile that takes the items too.
 * @param titles - The title of each item, by its binder ID.
 * @param placeless - The first line of each item that has no place in that compile.
 */
export function unsureLines(
  aligned: AlignedFile,
  titles: ReadonlyMap<string, string | undefined>,
  placeless: readonly PlacedLine[],
): Unsure {
  const { was, now, steps } = aligned;
  const first = firstLines(was);
  const unsure: Unsure = { out: new Map(), near: new Map(), own: new Map(), titles: new Set() };
  for (const [at, step] of steps.entries()) {
    const line = step.kind === 'came' ? undefined : was[step.was]!;
    const item = line?.item;
    if (line === undefined || item === undefined || !titles.has(item) || first.get(item) !== line) {
      continue;
    }
    if (step.kind === 'absent') {
      const last = steps.findLastIndex(
        (each) => 'was' in each && was[each.was]!.section === line.section,
      );
      const own = new Set(was.flatMap((each) => (each.item === item ? [each.words] : [])));
      const sides = [besideStep(aligned, at, -1, own), besideStep(aligned, last, 1, own)];
      takeAbsent(aligned, unsure, { item, first: line, sides });
      continue;
    }
    takeAbove(aligned, unsure, { item, first: line, at, title: titles.get(item) });
    takeNewSection(aligned, unsure, item);
  }
  const came = steps.flatMap((step) => (step.kind === 'came' ? [step.now] : []));
  for (const line of placeless) {
    const telling = tellingOf(line);
    if (telling === 'nothing') {
      edgeLines(aligned).forEach((each) => add(unsure.out, each, line.item!));
    } else if (telling === 'layout') {
      came
        .filter((each) => now[each]!.words.startsWith(line.layout))
        .forEach((each) => unsure.own.set(each, line.item!));
    }
  }
  return unsure;
}
