/**
 * The lines of a file that can be of an item that the compile leaves out, or of the item beside it. The
 * compile says where such an item stands. Where nothing of the format stands between the two, no one
 * can tell new text of the one from other words of the other.
 */
import { isBetween } from '../compile/file-sections.ts';
import { likeness } from '../compile/aligned-lines.ts';
import type { LineStep } from '../compile/aligned-lines.ts';
import type { AlignedFile } from '../compile/file-sections.ts';
import { goneWords, isFrom } from '../compile/gone-words.ts';
import { GAPS, HASHES, startsAs, tellingOf } from '../compile/placed-lines.ts';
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
  /** The lines that come in, where the file holds no line of such an item and they can be of it. */
  near: Map<number, Set<string>>;
  /** The lines that are in the place of such an item, as its layout or its own words tell. */
  own: Map<number, string>;
  /** The lines with the title of such an item, whose layout writes none now. */
  titles: Set<number>;
}

/** Puts an item in the set of a line. */
function add(lines: Map<number, Set<string>>, line: number, item: string): void {
  lines.set(line, (lines.get(line) ?? new Set()).add(item));
}

/** How much of the words of a line stands in a line of an item where it is that line with an edit. */
const MOST = 0.5;

/** The file beside its compile, with the words that went from it and the lines that only moved. */
interface Reading extends AlignedFile {
  /** Whether a line that came has words that went from an item that compiles, so that it is not new. */
  isMoved: (line: number) => boolean;
}

/** An item that the compile leaves out and that the file holds no line of. */
interface LackedItem {
  item: string;
  /** Its lines, as the compile would write them. */
  own: readonly PlacedLine[];
}

/** Takes the lines that came or changed where an item can stand that the file holds no line of. */
function takeLacked(
  { was, now, isMoved }: Reading,
  unsure: Unsure,
  { item, own }: LackedItem,
  { came, changed }: Beside,
): void {
  const [first] = own;
  const telling = tellingOf(first!);
  if (telling === 'heading') {
    return;
  }
  const lines = came.toSorted((a, b) => a - b).filter((line) => !now[line]!.isBreak);
  const isOwn = (line: number) => {
    const { words } = now[line]!;
    return telling === 'layout'
      ? startsAs(words, first!.layout)
      : own.some((each) => likeness(each.words, words) > MOST);
  };
  const from = lines.findIndex((line) => !isMoved(line) && isOwn(line));
  // Text below a heading that came is a new section.
  const heading = lines.findIndex((line) => HASHES.test(now[line]!.words));
  for (const [at, line] of lines.entries()) {
    if (isMoved(line)) {
      continue;
    }
    if (from >= 0 && at >= from) {
      unsure.own.set(line, item);
    } else if (telling === 'nothing' && (heading < 0 || at < heading)) {
      add(unsure.near, line, item);
    }
  }
  for (const step of changed) {
    if (likeness(was[step.was]!.words, now[step.now]!.words) > 0) {
      continue;
    }
    if (telling === 'nothing' && isOwn(step.now)) {
      unsure.own.set(step.now, item);
    } else {
      add(unsure.near, step.now, item);
    }
  }
}

/** Whether a step is a line break between two sections that the file has no more. */
const isGap = (was: readonly PlacedLine[], step: LineStep): boolean =>
  step.kind === 'gone' && isBetween(was[step.was]!);

/** Takes the lines right above the first line of an item, where nothing stands between. */
function takeAbove(
  { was, now, steps, isMoved }: Reading,
  unsure: Unsure,
  { item, first, at, title }: { item: string; first: PlacedLine; at: number; title?: string },
): void {
  if (tellingOf(first) !== 'nothing') {
    return;
  }
  const above = steps.slice(0, at).toReversed();
  const [next] = above;
  // More than one empty line stands between two sections alone.
  if (next?.kind === 'came' && now[next.now]!.words === GAPS.emptyLines) {
    return;
  }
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
  lines.filter((line) => !isMoved(line)).forEach((line) => add(unsure.out, line, item));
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
function edgeLines({ was, now, steps }: AlignedFile): Beside {
  const there = steps.filter(({ kind }) => kind !== 'absent');
  const isOther = (
    step: LineStep | undefined,
  ): step is Extract<LineStep, { kind: 'came' | 'changed' }> =>
    step?.kind === 'came' ||
    (step?.kind === 'changed' && likeness(was[step.was]!.words, now[step.now]!.words) === 0);
  const edges: Beside = { came: [], changed: [] };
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
      edges.came.push(...run.flatMap((step) => (step.kind === 'came' ? [step.now] : [])));
      edges.changed.push(...run.filter((step) => step.kind === 'changed'));
    }
    at = end;
  }
  return edges;
}

/**
 * The lines of a file that can be of an item that the compile leaves out, or of one beside it.
 *
 * @param aligned - The file beside the compile that takes the items too.
 * @param titles - The title of each item, by its binder ID.
 * @param placeless - The lines of each item that has no place in that compile.
 */
export function unsureLines(
  aligned: AlignedFile,
  titles: ReadonlyMap<string, string | undefined>,
  placeless: readonly (readonly PlacedLine[])[],
): Unsure {
  const { was, now, steps } = aligned;
  const first = firstLines(was);
  const gone = [...goneWords(aligned).values()];
  const isMoved = (line: number) => gone.some((words) => isFrom(now[line]!.words, words));
  const reading: Reading = { ...aligned, isMoved };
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
      const own = was.filter((each) => each.item === item && !each.isBreak);
      const words = new Set(own.map((each) => each.words));
      const beside = [besideStep(aligned, at, -1, words), besideStep(aligned, last, 1, words)];
      beside.forEach((side) => takeLacked(reading, unsure, { item, own }, side));
      continue;
    }
    takeAbove(reading, unsure, { item, first: line, at, title: titles.get(item) });
    takeNewSection(aligned, unsure, item);
  }
  const edges = edgeLines(aligned);
  const came = steps.flatMap((step) => (step.kind === 'came' ? [step.now] : []));
  for (const own of placeless) {
    const isTold = tellingOf(own[0]!) === 'layout';
    const beside = isTold ? { came, changed: [] } : edges;
    takeLacked(reading, unsure, { item: own[0]!.item!, own }, beside);
  }
  return unsure;
}
