/**
 * The lines of section layouts that a file has once more than its compile. They can be a new section, and
 * then stay out. Inside an item they can be a block of the person's own, which is text of that item.
 */
import type { LineStep } from './aligned-lines.ts';
import type { AlignedFile } from './file-sections.ts';
import { HASHES } from './placed-lines.ts';
import type { FileLine, PlacedLine } from './placed-lines.ts';

/** The lines of a file that came, and the steps where they stand. */
interface Came {
  from: number;
  to: number;
  came: readonly number[];
}

/** The lines that section layouts write alone, by their words: above an item's own text, and below it. */
interface LayoutWords {
  above: ReadonlySet<string>;
  below: ReadonlySet<string>;
}

/** The lines of a file that came in some steps, without the gaps. */
const linesOf = (now: readonly FileLine[], steps: readonly LineStep[]): FileLine[] =>
  steps.flatMap((step) =>
    step.kind === 'came' && !now[step.now]!.isBreak ? [now[step.now]!] : [],
  );

/** Whether a line is text of a section layout alone. */
const isLayout = ({ isOwn, layout }: PlacedLine) => !isOwn && layout.trim() !== '';

/** Whether a line holds text of an item that is no title. */
const isText = ({ isOwn, isTitle }: PlacedLine) => isOwn && !isTitle;

/** The lines of the layouts of the sections that hold text, by the side of it that they stand on. */
function layoutWords(was: readonly PlacedLine[]): LayoutWords {
  const [above, below] = [new Set<string>(), new Set<string>()];
  for (const lines of Map.groupBy(was, ({ section }) => section).values()) {
    const first = lines.findIndex(isText);
    for (const [at, line] of lines.entries()) {
      if (first >= 0 && isLayout(line)) {
        (at < first ? above : below).add(line.words);
      }
    }
  }
  return { above, below };
}

/** The marks that a line starts with, such as `:::`, or its first word where it starts with none. */
const START = /^(?:[^\p{L}\p{N}\s]+|\S+)/u;

const startOf = (words: string) => START.exec(words)![0];

/** Whether the lines that came stand inside one section: not past its first line or its last one. */
function isInside(
  { was, steps }: AlignedFile,
  { from, to }: Came,
  { above, below }: LayoutWords,
): boolean {
  const placed = (some: AlignedFile['steps']) =>
    some.flatMap((step) => ('was' in step && !was[step.was]!.isBreak ? [was[step.was]!] : []));
  const [before, after] = [placed(steps.slice(0, from)).at(-1), placed(steps.slice(to))[0]];
  return (
    before !== undefined &&
    before.section === after?.section &&
    !(isLayout(before) && below.has(before.words)) &&
    !(isLayout(after) && above.has(after.words))
  );
}

/** The blocks that some lines start and do not end: by the first line of a layout, and by a line like it. */
interface OpenBlocks {
  layouts: number;
  others: number;
}

/**
 * The blocks that are open after some lines. A block starts with the first line of a layout, or with a line
 * that starts as a line of a layout does, and it ends with a last one. None where a line ends no block, or
 * where a section starts.
 */
function openAfter(
  lines: readonly FileLine[],
  { above, below }: LayoutWords,
): OpenBlocks | undefined {
  const starts = new Set([...above, ...below].map(startOf));
  const open: OpenBlocks = { layouts: 0, others: 0 };
  let isHeaded = false;
  for (const { words } of lines) {
    if (below.has(words)) {
      if (open.layouts + open.others === 0) {
        return undefined;
      }
      open[open.layouts > 0 ? 'layouts' : 'others'] -= 1;
    } else if (above.has(words)) {
      // A heading above the first line of a layout starts a section.
      if (isHeaded) {
        return undefined;
      }
      open.layouts += 1;
    } else if (HASHES.test(words)) {
      isHeaded ||= open.layouts + open.others === 0;
    } else if (starts.has(startOf(words))) {
      open.others += 1;
    }
  }
  return open;
}

/**
 * The lines of a compile and of its file, where a block that came at the end of an item keeps its own last
 * line. That line can be the same as the last one of the layout, which then is the next one like it.
 */
export function withWholeBlocks(aligned: AlignedFile): AlignedFile {
  const { was, now } = aligned;
  const steps = [...aligned.steps];
  const words = layoutWords(was);
  for (const [at, step] of steps.entries()) {
    if (
      step.kind !== 'same' ||
      !isLayout(was[step.was]!) ||
      !words.below.has(was[step.was]!.words)
    ) {
      continue;
    }
    const from = steps.slice(0, at).findLastIndex(({ kind }) => kind !== 'came') + 1;
    const open = openAfter(linesOf(now, steps.slice(from, at)), words);
    // A gap of one text alone stands between the two lines.
    const isGap = (each: LineStep) =>
      (each.kind === 'came' && now[each.now]!.isBreak) ||
      (each.kind === 'gone' && was[each.was]!.isBreak);
    const gaps = steps.slice(at + 1);
    gaps.splice(
      Math.max(
        gaps.findIndex((each) => !isGap(each)),
        0,
      ),
    );
    const next = at + gaps.length + 1;
    const last = steps[next];
    if (
      open !== undefined &&
      open.layouts + open.others > 0 &&
      last?.kind === 'came' &&
      now[last.now]!.words === was[step.was]!.words
    ) {
      steps.splice(
        at,
        gaps.length + 2,
        { kind: 'came', now: step.now },
        ...gaps.filter(({ kind }) => kind === 'came'),
        { ...step, now: last.now },
        ...gaps.filter(({ kind }) => kind === 'gone'),
      );
    }
  }
  return { was, now, steps };
}

/**
 * Where the last line of a layout stands below a block that came and that ends with the same line, in both
 * texts. The blocks above it are of the item, and it is of the layout.
 */
export function endsBelowBlocks({ was, now, steps }: AlignedFile): { was: number; now: number }[] {
  const { below } = layoutWords(was);
  return steps.flatMap((step, at) => {
    if (step.kind !== 'same' || !isLayout(was[step.was]!) || !below.has(was[step.was]!.words)) {
      return [];
    }
    const from = steps.slice(0, at).findLastIndex(({ kind }) => kind !== 'came') + 1;
    const came = linesOf(now, steps.slice(from, at));
    return came.some(({ words }) => words === was[step.was]!.words)
      ? [{ was: was[step.was]!.start, now: now[step.now]!.start }]
      : [];
  });
}

/**
 * The lines of section layouts that lines which came repeat, as a new section does, each text once. None
 * where those lines stand inside an item as whole blocks.
 *
 * @param aligned - The lines of the compile and of the file.
 * @param run - The lines that came, and the steps where they stand.
 * @returns The places of the repeated lines in the compile.
 */
export function repeatedLayouts(aligned: AlignedFile, run: Came): number[] {
  const { was, now } = aligned;
  const lines = run.came.map((at) => now[at]!);
  const left = new Set(lines.map(({ words }) => words));
  const places = was.flatMap((line, at) => (isLayout(line) && left.delete(line.words) ? [at] : []));
  if (places.length === 0) {
    return [];
  }
  const words = layoutWords(was);
  // Where one line is both the first and the last, nothing tells a block from two sections.
  const isTold = [...words.above].every((each) => !words.below.has(each));
  const isWhole = openAfter(lines, words)?.layouts === 0;
  return isTold && isWhole && isInside(aligned, run, words) ? [] : places;
}
