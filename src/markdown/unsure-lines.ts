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
import { GAPS, HASHES, ownText, startsAs, tellingOf } from '../compile/placed-lines.ts';
import type { FileLine, PlacedLine } from '../compile/placed-lines.ts';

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
): Beside & { near: Beside } {
  const beside: Beside = { came: [], changed: [] };
  let near: Beside | undefined;
  for (let next = at + by; next >= 0 && next < steps.length; next += by) {
    const step = steps[next]!;
    if (step.kind === 'same' && !isBetween(was[step.was]!) && !own.has(was[step.was]!.words)) {
      break;
    }
    // Past a line of the format that the file has, the lines are of the section of that one.
    if (step.kind === 'same' && !was[step.was]!.isBreak && !was[step.was]!.isOwn) {
      near ??= { came: [...beside.came], changed: [...beside.changed] };
    }
    if (step.kind === 'came') {
      beside.came.push(step.now);
    } else if (step.kind === 'changed') {
      beside.changed.push(step);
      if (!saysOther(was[step.was]!, now[step.now]!)) {
        break;
      }
    }
  }
  return { ...beside, near: near ?? beside };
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
  /** The lines that new text in their place moved one down, in the first line of a section. */
  movedDown: ReadonlySet<number>;
}

/** An item that the compile leaves out and that the file holds no line of. */
interface LackedItem {
  item: string;
  /** Its lines, as the compile would write them. */
  own: readonly PlacedLine[];
}

/** What a line says that changed, without the words that the layout writes before its text. */
function saysOther(was: PlacedLine, { words }: FileLine): boolean {
  const { before } = was;
  const isThere = before !== '' && words.startsWith(before);
  const [old, text] = isThere ? [was.words, words].map((all) => all.slice(before.length)) : [];
  return likeness(old ?? was.words, text ?? words) === 0;
}

/** Whether a layout writes text of its own in the heading that is the first line of an item. */
const isHeadingOfOwn = ({ before, after }: PlacedLine): boolean =>
  withoutHashes(before) + after !== '';

/** The lines of a file that can be of an item whose layout it has with other words. */
interface OtherLayout {
  /** The lines that the compile lacks, or has other words for. */
  lines: readonly number[];
  /** Those of them that stand at the border of a section, where the item can stand. */
  border: readonly number[];
}

/** Whether a line has an end of an item's text in it, beside what can be the line of the layout there. */
function isJoined({ words }: FileLine, own: readonly PlacedLine[]): boolean {
  const texts = own.filter(({ isOwn }) => isOwn).map(ownText);
  const [first, last] = [own[0]!, own.at(-1)!];
  return (
    (!first.isOwn && words.endsWith(` ${texts[0]}`)) ||
    (!last.isOwn && words.startsWith(`${texts.at(-1)} `))
  );
}

/** Whether a line is one of an item, or the first one with other text of the layout before its own. */
function isLineOf({ words }: FileLine, own: readonly PlacedLine[]): boolean {
  const first = own[0]!;
  if (tellingOf(first) === 'heading') {
    const isOther = !(startsAs(words, first.before) && words.endsWith(first.after));
    return (
      isHeadingOfOwn(first) && HASHES.test(words) && isOther && likeness(first.words, words) > 0
    );
  }
  const text = ownText(first);
  return (
    own.some((each) => each.words === words) ||
    (first.isOwn && !startsAs(words, first.layout) && words.endsWith(text))
  );
}

/** Whether one of some lines starts with the text of a layout that the first line of an item has. */
const hasLayout = (
  now: readonly FileLine[],
  lines: readonly number[],
  first: PlacedLine,
): boolean =>
  tellingOf(first) === 'layout' && lines.some((line) => startsAs(now[line]!.words, first.layout));

/** Lines of a file in runs, each with no other line in between. */
function runsOf(now: readonly FileLine[], lines: readonly number[]): number[][] {
  const runs: number[][] = [];
  for (const line of lines.toSorted((a, b) => a - b)) {
    const above = runs.at(-1)?.at(-1);
    if (above !== undefined && now.slice(above + 1, line).every(({ isBreak }) => isBreak)) {
      runs.at(-1)!.push(line);
    } else {
      runs.push([line]);
    }
  }
  return runs;
}

/**
 * Takes the lines that can be of an item whose layout the file has with other words. A run of lines with a
 * whole line of the item stays out. Lines at a border that only share a word with it come in, and are named.
 */
function takeOtherLayout(
  { now, isMoved, movedDown }: Reading,
  unsure: Unsure,
  { item, own }: LackedItem,
  { lines, border }: OtherLayout,
): void {
  // A break that came beside a line says that a section starts or ends there.
  const isAtBorder = (line: number) =>
    border.includes(line) || [line - 1, line + 1].some((at) => now[at]?.isBreak);
  const isHeld = (line: number) =>
    !isMoved(line) &&
    (isLineOf(now[line]!, own) || (isAtBorder(line) && isJoined(now[line]!, own)));
  const others = lines.filter((line) => !movedDown.has(line));
  const runs = runsOf(now, others);
  runs
    .filter((run) => run.some(isHeld))
    .flat()
    .forEach((line) => add(unsure.out, line, item));
  if (tellingOf(own[0]!) === 'heading') {
    return;
  }
  border
    .filter((line) => !unsure.out.get(line)?.has(item) && !isMoved(line) && !movedDown.has(line))
    .filter((line) => own.some(({ words }) => likeness(words, now[line]!.words) > 0))
    .forEach((line) => add(unsure.near, line, item));
}

/** Takes the lines that came or changed where an item can stand that the file holds no line of. */
function takeLacked(
  reading: Reading,
  unsure: Unsure,
  { item, own }: LackedItem,
  { came, changed }: Beside,
  border: Beside,
): void {
  const { was, now, isMoved } = reading;
  const [first] = own;
  const telling = tellingOf(first!);
  const lines = came.toSorted((a, b) => a - b).filter((line) => !now[line]!.isBreak);
  const isTold = hasLayout(now, lines, first!);
  if (telling !== 'nothing' && !isTold) {
    const placed = ({ came: some, changed: others }: Beside) => [
      ...some.filter((line) => !now[line]!.isBreak),
      ...others.filter((step) => saysOther(was[step.was]!, now[step.now]!)).map((step) => step.now),
    ];
    const all = [...new Set([...placed({ came, changed }), ...placed(border)])];
    takeOtherLayout(reading, unsure, { item, own }, { lines: all, border: placed(border) });
    return;
  }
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
    (step?.kind === 'changed' && saysOther(was[step.was]!, now[step.now]!));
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
  const movedDown = new Set(
    steps.flatMap((step, at) => {
      const above = steps[at - 1];
      const isDown =
        step.kind === 'came' &&
        above?.kind === 'changed' &&
        now[step.now]!.words === ownText(was[above.was]!);
      return isDown ? [step.now] : [];
    }),
  );
  const reading: Reading = { ...aligned, isMoved, movedDown };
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
      const came = beside.flatMap((side) => side.came).filter((each) => !now[each]!.isBreak);
      if (tellingOf(line) !== 'nothing' && !hasLayout(now, came, line)) {
        // New lines on both sides of the place can be one text, and one of them says whose.
        takeOtherLayout(reading, unsure, { item, own }, { lines: came, border: [] });
      }
      beside.forEach((side) => takeLacked(reading, unsure, { item, own }, side, side.near));
      continue;
    }
    takeAbove(reading, unsure, { item, first: line, at, title: titles.get(item) });
    takeNewSection(aligned, unsure, item);
  }
  const edges = edgeLines(aligned);
  const came = steps.flatMap((step) => (step.kind === 'came' ? [step.now] : []));
  for (const own of placeless) {
    const isTold = tellingOf(own[0]!) !== 'nothing';
    const beside = isTold ? { came, changed: [] } : edges;
    takeLacked(reading, unsure, { item: own[0]!.item!, own }, beside, edges);
  }
  return unsure;
}
