/**
 * The stretches of a file beside its compile where a line of the format went: the text of a section layout,
 * or a separator. Each has the lines that came there, and the marks that those can be.
 */
import type { BoundText } from '../rtf/bound-text.ts';
import { marksOf } from '../rtf/mark-index.ts';
import { likeness } from './aligned-lines.ts';
import type { LineStep } from './aligned-lines.ts';
import type { AlignedFile } from './file-sections.ts';
import { edgeWord } from './line-words.ts';
import { HASHES, ownText, startsAs } from './placed-lines.ts';
import type { PlacedLine } from './placed-lines.ts';

/** Steps side by side whose lines differ, by the places of the first and of the one after the last. */
interface Run {
  from: number;
  to: number;
}

/**
 * Whether a step says that its lines differ. A line with other words still says which line it is where it
 * keeps a word, or what the layout writes in the same line.
 */
export function isOther({ was, now }: AlignedFile, step: LineStep): boolean {
  if (step.kind !== 'changed') {
    return step.kind !== 'same';
  }
  const { words, before, after } = was[step.was]!;
  return before + after === '' && likeness(words, now[step.now]!.words) === 0;
}

/** The runs of steps whose lines differ. */
function runsOf(aligned: AlignedFile): Run[] {
  const runs: Run[] = [];
  for (const [at, step] of aligned.steps.entries()) {
    if (!isOther(aligned, step)) {
      continue;
    }
    const last = runs.at(-1);
    if (last?.to === at) {
      last.to += 1;
    } else {
      runs.push({ from: at, to: at + 1 });
    }
  }
  return runs;
}

/** Whether a line of a compile is text of a section layout or of a separator alone. */
export const isMark = (compiled: BoundText, line: PlacedLine): boolean =>
  !line.isBreak &&
  !line.isOwn &&
  (line.layout.trim() !== '' || marksOf(compiled).of('format').touching(line).length > 0);

/** Whether the layout writes text before the item's own in a line. */
export const startsWithMark = ({ isOwn, isTitle, layout }: PlacedLine): boolean =>
  isOwn && !isTitle && layout.trim() !== '';

/** What a read of the marks goes by: the compile, the file, and the file beside the compile. */
export interface Reading {
  compiled: BoundText;
  text: string;
  aligned: AlignedFile;
}

/** The lines of a run, by their places in both texts. */
export interface RunLines extends Run {
  /** The lines that went, without the gaps. */
  gone: number[];
  /** The lines that came or have other words, without the gaps. */
  came: number[];
}

/** A run with its lines. */
function withLines({ was, now, steps }: AlignedFile, run: Run): RunLines {
  const own = steps.slice(run.from, run.to);
  return {
    ...run,
    gone: own.flatMap((step) =>
      step.kind === 'gone' && !was[step.was]!.isBreak ? [step.was] : [],
    ),
    came: own.flatMap((step) => ('now' in step && !now[step.now]!.isBreak ? [step.now] : [])),
  };
}

/**
 * The marks that went in a run. Text of the layout before an item's own is there still where a line of
 * the run starts with it, such as where a person wraps the line.
 */
function marksOfRun({ compiled, aligned: { was, now } }: Reading, run: RunLines): number[] {
  const started = run.gone.filter((at) => startsWithMark(was[at]!));
  const isThere = (line: number) =>
    started.some((at) => startsAs(now[line]!.words, was[at]!.layout));
  const count = run.came.filter(isThere).length;
  const lost = new Set(started.slice(count));
  return run.gone.filter((at) => isMark(compiled, was[at]!) || lost.has(at));
}

/** A run whose lines can be some marks of the format. */
export interface MarkRun {
  run: RunLines;
  /** The marks, by their places in the compile. */
  marks: number[];
  isMoved: boolean;
  /** Whether the file has the marks there once more than the format writes them. */
  isMore: boolean;
}

/** The runs in order, with those that share lines as one. */
function apart(aligned: AlignedFile, found: readonly MarkRun[]): MarkRun[] {
  const made: MarkRun[] = [];
  for (const each of found.toSorted((a, b) => a.run.from - b.run.from)) {
    const last = made.at(-1);
    if (last === undefined || last.run.to <= each.run.from) {
      made.push(each);
      continue;
    }
    made[made.length - 1] = {
      run: withLines(aligned, {
        from: last.run.from,
        to: Math.max(last.run.to, each.run.to),
      }),
      marks: [...new Set([...last.marks, ...each.marks])],
      isMoved: last.isMoved && each.isMoved,
      isMore: last.isMore && each.isMore,
    };
  }
  return made;
}

/** The steps beside a place that are not the same in both texts, up or down from it. */
function differing({ steps }: AlignedFile, at: number, by: 1 | -1): number {
  let end = at + by;
  while (steps[end] !== undefined && steps[end]!.kind !== 'same') {
    end += by;
  }
  return end;
}

/**
 * The run around a mark that the file has, where text of its item moved past it to a place that holds no
 * text of an item: beside another mark, a title or an end of the file. So the mark moved, and not the text.
 */
function slidPast({ compiled, aligned }: Reading, at: number): RunLines | undefined {
  const { was, now, steps } = aligned;
  const step = steps[at]!;
  if (step.kind !== 'same' || !isMark(compiled, was[step.was]!)) {
    return undefined;
  }
  const [top, end] = [differing(aligned, at, -1) + 1, differing(aligned, at, 1)];
  const isBare = (beside: LineStep | undefined) => {
    const line = beside !== undefined && 'was' in beside ? was[beside.was]! : undefined;
    return line === undefined || line.isBreak || line.isTitle || isMark(compiled, line);
  };
  const [above, below] = [steps.slice(top, at), steps.slice(at + 1, end)];
  const crossed = (one: readonly LineStep[], other: readonly LineStep[]) =>
    one.some(
      (came) =>
        came.kind === 'came' &&
        !now[came.now]!.isBreak &&
        other.some((gone) => gone.kind !== 'came' && was[gone.was]!.words === now[came.now]!.words),
    );
  const isSlid =
    (crossed(above, below) && isBare(steps[top - 1])) ||
    (crossed(below, above) && isBare(steps[end]));
  return isSlid ? withLines(aligned, { from: top, to: end }) : undefined;
}

/** Whether a line has other words behind the text of its layout, and its own words came in the run below it. */
function hasMovedDown({ was, now, steps }: AlignedFile, at: number, { came }: RunLines): boolean {
  const step = steps[at];
  if (step?.kind !== 'changed') {
    return false;
  }
  const own = ownText(was[step.was]!);
  return came.some((line) => now[line]!.words === own);
}

/**
 * A run with the one beside it, where the line between the two is like one that went from the run. Either
 * of the two lines can be the one that the file has, so what stands past it can be in the place of both.
 */
function pastLike(aligned: AlignedFile, run: RunLines): RunLines {
  const { was, steps } = aligned;
  const gone = new Set(
    steps
      .slice(run.from, run.to)
      .flatMap((step) => ('was' in step && was[step.was]!.isOwn ? [was[step.was]!.words] : [])),
  );
  const isLike = (at: number) => {
    const step = steps[at];
    return step?.kind === 'same' && gone.has(was[step.was]!.words);
  };
  const [above, below] = [run.from - 1, run.to];
  const [from, to] = [
    isLike(above) ? differing(aligned, above, -1) + 1 : run.from,
    isLike(below) ? differing(aligned, below, 1) : run.to,
  ];
  const start = from < above ? from : run.from;
  return withLines(aligned, {
    from: hasMovedDown(aligned, start - 1, run) ? start - 1 : start,
    to: to > below + 1 ? to : run.to,
  });
}

/**
 * A run where marks went, with the line beside it that can have one of them in it: a line of an item that
 * has other words on the side of the run.
 */
function withJoined({ compiled, aligned }: Reading, run: RunLines): RunLines {
  const { was, now, steps } = aligned;
  if (!run.gone.some((at) => isMark(compiled, was[at]!))) {
    return run;
  }
  const isJoined = (at: number, isFirst: boolean) => {
    const step = steps[at];
    return (
      step?.kind === 'changed' &&
      was[step.was]!.isOwn &&
      edgeWord(was[step.was]!.words, isFirst) !== edgeWord(now[step.now]!.words, isFirst)
    );
  };
  return withLines(aligned, {
    from: isJoined(run.from - 1, false) ? run.from - 1 : run.from,
    to: isJoined(run.to, true) ? run.to + 1 : run.to,
  });
}

/** Whether a line starts with its layout's text still, with other text behind it. */
function isShifted({ was, now }: AlignedFile, step: LineStep): boolean {
  if (step.kind !== 'changed') {
    return false;
  }
  const [line, { words }] = [was[step.was]!, now[step.now]!];
  return (
    startsWithMark(line) && startsAs(words, line.layout) && likeness(ownText(line), words) === 0
  );
}

/**
 * The line below a run that lost what the layout writes before it, by its place in the compile, where the
 * file has the item's text still. So a line that came in the run can have that. Lines between the two can
 * have moved one down, each in the place of the next one.
 */
function lostStart(aligned: AlignedFile, { to }: Run): { mark: number; to: number } | undefined {
  const { was, now, steps } = aligned;
  const isBreak = (step: LineStep) =>
    'was' in step ? was[step.was]!.isBreak : now[step.now]!.isBreak;
  const below = steps.slice(to).findIndex((step) => !isBreak(step) && !isShifted(aligned, step));
  if (below < 0) {
    return undefined;
  }
  const from = to + below;
  // The next line of the item can have the same text, and then either of the two is the one that stays.
  const there = steps.slice(from, differing(aligned, from - 1, 1) + 1);
  const has = (text: string) =>
    there.some((step) => 'now' in step && now[step.now]!.words === text);
  const nth = there.findIndex(
    (step) =>
      step.kind === 'gone' && startsWithMark(was[step.was]!) && has(ownText(was[step.was]!)),
  );
  const step = there[nth];
  return step?.kind === 'gone' ? { mark: step.was, to: from + nth + 1 } : undefined;
}

/** A run of lines that differ, with the marks that went in it or beside it. */
function readRun(reading: Reading, each: Run): Pick<MarkRun, 'run' | 'marks'> {
  const { aligned } = reading;
  const run = withLines(aligned, each);
  const marks = marksOfRun(reading, run);
  const joined = withJoined(reading, run);
  const lost = run.came.length === 0 ? undefined : lostStart(aligned, run);
  return lost === undefined
    ? { run: joined, marks }
    : {
        run: withLines(aligned, { from: joined.from, to: lost.to }),
        marks: [...marks, lost.mark],
      };
}

/**
 * The lines of section layouts that lines which came repeat, as a new section does, each text once. A
 * heading among those lines says itself where a new section starts.
 */
function repeated({ was, now }: AlignedFile, { came }: RunLines): number[] {
  const words = new Set(came.map((line) => now[line]!.words));
  if ([...words].some((each) => HASHES.test(each))) {
    return [];
  }
  return was.flatMap((line, at) =>
    !line.isOwn && line.layout.trim() !== '' && words.delete(line.words) ? [at] : [],
  );
}

/**
 * The runs of lines that can be lines of the format with other words, or that are such lines at another
 * place, in order.
 */
export function markRuns(reading: Reading): MarkRun[] {
  const { aligned } = reading;
  const { was, now, steps } = aligned;
  const runs = runsOf(aligned).map((each) => readRun(reading, each));
  const slid = steps.flatMap((step, at): MarkRun[] => {
    const run = slidPast(reading, at);
    return run === undefined || !('was' in step)
      ? []
      : [{ run, marks: [step.was], isMoved: true, isMore: false }];
  });
  const isIn = ({ from, to }: Run) => slid.some(({ run }) => run.from <= from && to <= run.to);
  const lost = runs.flatMap(({ marks }) => marks);
  const rest = runs.filter(({ run }) => run.came.length > 0 && !isIn(run));
  const found = rest.flatMap(({ run, marks }): MarkRun[] => {
    if (marks.length > 0) {
      return [{ run: pastLike(aligned, run), marks, isMoved: false, isMore: false }];
    }
    const moved = lost.filter((mark) =>
      run.came.some((place) => now[place]!.words === was[mark]!.words),
    );
    if (moved.length > 0) {
      return [{ run, marks: moved, isMoved: true, isMore: false }];
    }
    const more = repeated(aligned, run);
    return more.length === 0 ? [] : [{ run, marks: more, isMoved: false, isMore: true }];
  });
  return apart(aligned, [...slid, ...found]);
}
