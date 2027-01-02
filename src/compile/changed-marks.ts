/**
 * The lines of a file that can be a changed line of what the format writes around the items: the text of a
 * section layout, or a separator. Where such a line went, a line that came in its place can be that one with
 * other words, or new text of the item. Nothing in the file tells which.
 */
import type { BoundText } from '../rtf/bound-text.ts';
import { marksOf } from '../rtf/mark-index.ts';
import { likeness } from './aligned-lines.ts';
import type { LineStep } from './aligned-lines.ts';
import type { BlockPlace } from './compiled-changes.ts';
import type { AlignedFile } from './file-sections.ts';
import { ownText, startsAs } from './placed-lines.ts';
import type { FileLine, PlacedLine } from './placed-lines.ts';

/** Lines of a file that can be lines of the format with other words. */
export interface ChangedMark {
  /** The lines that the format writes, or starts, and that the file has no more. */
  marks: PlacedLine[];
  /** The lines of the file that can be those, or text of an item. */
  lines: FileLine[];
  /** The items beside them, by their binder IDs. */
  items: string[];
  /** The lines of the items that went from the stretch, and that the file has at another place. */
  elsewhere: PlacedLine[];
  /** Whether the file has a line of the format at another place. */
  isMoved: boolean;
  /** The stretch between the lines above and below that are the same, in the compile. */
  was: BlockPlace;
  /** The same stretch in the file. */
  now: BlockPlace;
}

/** Steps side by side whose lines differ, by the places of the first and of the one after the last. */
interface Run {
  from: number;
  to: number;
}

/**
 * Whether a step says that its lines differ. A line with other words still says which line it is where it
 * keeps a word, or what the layout writes in the same line.
 */
function isOther({ was, now }: AlignedFile, step: LineStep): boolean {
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
const isMark = (compiled: BoundText, line: PlacedLine): boolean =>
  !line.isBreak &&
  !line.isOwn &&
  (line.layout.trim() !== '' || marksOf(compiled).of('format').touching(line).length > 0);

/** Whether the layout writes text before the item's own in a line. */
const startsWithMark = ({ isOwn, isTitle, layout }: PlacedLine): boolean =>
  isOwn && !isTitle && layout.trim() !== '';

/** The items beside a line of a compile: the one whose section holds it, or those above and below it. */
function itemsBeside(was: readonly PlacedLine[], at: number): string[] {
  const { item } = was[at]!;
  if (item !== undefined) {
    return [item];
  }
  const above = was.slice(0, at).findLast((line) => line.item !== undefined)?.item;
  const below = was.slice(at).find((line) => line.item !== undefined)?.item;
  return [above, below].flatMap((each) => each ?? []);
}

/** The stretch of a text between the last line above a place and the first one below it. */
const between = (
  text: string,
  above: BlockPlace | undefined,
  below: BlockPlace | undefined,
): BlockPlace => ({ start: above?.end ?? 0, end: below?.start ?? text.length });

/** What a read of the marks goes by: the compile, the file, and the file beside the compile. */
interface Reading {
  compiled: BoundText;
  text: string;
  aligned: AlignedFile;
}

/** The lines of a run, by their places in both texts. */
interface RunLines extends Run {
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
interface MarkRun {
  run: RunLines;
  /** The marks, by their places in the compile. */
  marks: number[];
  isMoved: boolean;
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
    };
  }
  return made;
}

/** What a run says of some marks of the format, where its lines can be those. */
function markOf(
  { compiled, text, aligned }: Reading,
  { run: { from, to, came }, marks, isMoved }: MarkRun,
): ChangedMark {
  const { was, now, steps } = aligned;
  const [above, below] = [steps[from - 1], steps[to]];
  const wasAt = (step: LineStep | undefined) =>
    step !== undefined && 'was' in step ? was[step.was] : undefined;
  const nowAt = (step: LineStep | undefined) =>
    step !== undefined && 'now' in step ? now[step.now] : undefined;
  return {
    marks: marks.map((at) => was[at]!),
    lines: came.map((at) => now[at]!),
    elsewhere: [],
    items: [...new Set(marks.flatMap((at) => itemsBeside(was, at)))],
    isMoved,
    was: between(compiled.text, wasAt(above), wasAt(below)),
    now: between(text, nowAt(above), nowAt(below)),
  };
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

/** The marks, each with the lines of the items that only moved out of its stretch. */
function withElsewhere(
  { was, now, steps }: AlignedFile,
  found: readonly ChangedMark[],
): ChangedMark[] {
  const isHeld = ({ start }: FileLine) =>
    found.some((mark) => mark.now.start <= start && start < mark.now.end);
  const came = steps.flatMap((step) =>
    step.kind === 'came' && !now[step.now]!.isBreak && !isHeld(now[step.now]!)
      ? [now[step.now]!.words]
      : [],
  );
  const gone = steps.flatMap((step) =>
    step.kind === 'gone' || step.kind === 'changed' ? [was[step.was]!] : [],
  );
  return found.map((mark) => {
    const elsewhere = gone.filter((line) => {
      const isHere = line.isOwn && mark.was.start <= line.start && line.end <= mark.was.end;
      const place = isHere ? came.indexOf(line.words) : -1;
      came.splice(place, place < 0 ? 0 : 1);
      return place >= 0;
    });
    return { ...mark, elsewhere };
  });
}

/**
 * The lines of a file that can be lines of the format with other words, or that are such lines at another
 * place.
 *
 * @param compiled - The compile, with its marks.
 * @param text - The file.
 * @param aligned - The lines of the two, as `alignedFile` gives them.
 */
export function changedMarks(
  compiled: BoundText,
  text: string,
  aligned: AlignedFile,
): ChangedMark[] {
  const { was, now, steps } = aligned;
  const reading = { compiled, text, aligned };
  const runs = runsOf(aligned).map((run) => withLines(aligned, run));
  const marksIn = (run: RunLines) => marksOfRun(reading, run);
  const slid = steps.flatMap((step, at): MarkRun[] => {
    const run = slidPast(reading, at);
    return run === undefined || !('was' in step) ? [] : [{ run, marks: [step.was], isMoved: true }];
  });
  const isIn = ({ from, to }: Run) => slid.some(({ run }) => run.from <= from && to <= run.to);
  const rest = runs.filter((run) => run.came.length > 0 && !isIn(run));
  const lost = runs.filter(({ came }) => came.length === 0).flatMap(marksIn);
  const found = rest.flatMap((run): MarkRun[] => {
    const marks = marksIn(run);
    if (marks.length > 0) {
      return [{ run: pastLike(aligned, run), marks, isMoved: false }];
    }
    const moved = lost.filter((mark) =>
      run.came.some((place) => now[place]!.words === was[mark]!.words),
    );
    return moved.length === 0 ? [] : [{ run, marks: moved, isMoved: true }];
  });
  const all = apart(aligned, [...slid, ...found]).map((each) => markOf(reading, each));
  return withElsewhere(aligned, all);
}

/** What says why lines stay out that can be lines of the format, as the file and the compile have them. */
export interface MaybeMark {
  /** The lines that the format writes. */
  was: readonly string[];
  /** The lines that the file has. */
  now: readonly string[];
  /** Whether the file has a line of the format at another place. */
  isMoved: boolean;
}

/** The words of the lines that can be lines of the format, and of those. */
export const wordsOfMark = ({ marks, lines, isMoved }: ChangedMark) => ({
  was: marks.map(({ words, layout, isOwn }) => (isOwn ? layout.trim() : words)),
  now: lines.map(({ words }) => words),
  isMoved,
});

/** Lines in quotes, as one list. */
const quoted = (lines: readonly string[]) => lines.map((line) => `"${line}"`).join(', ');

/** Why lines stay out that can be lines of the format. */
export function maybeMarkText({ was, now, isMoved }: MaybeMark): string {
  const isOne = now.length === 1;
  const them = isOne ? 'it' : 'them';
  const why = isMoved
    ? `The format writes ${quoted([...new Set(was)])} at another place than the file has it. So ${quoted(now)} can be text that the format writes, or text of an item`
    : `The format writes ${quoted(was)} there, and the file has ${quoted(now)} in its place. ${isOne ? 'That' : 'Those'} can be the text of the format with other words, or text of an item`;
  return `${why}, and nothing tells which. To change what the format writes, change its section layout or its separator. To take ${them} in as text, put ${them} in the item in the project.`;
}
