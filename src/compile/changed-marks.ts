/**
 * The lines of a file that can be a changed line of what the format writes around the items: the text of a
 * section layout, or a separator. Where such a line went, a line that came in its place can be that one with
 * other words, or new text of the item. Nothing in the file tells which.
 */
import type { BoundText } from '../rtf/bound-text.ts';
import type { LineStep } from './aligned-lines.ts';
import type { BlockPlace } from './compiled-changes.ts';
import type { AlignedFile } from './file-sections.ts';
import { isOther, markRuns } from './mark-runs.ts';
import type { MarkRun, Reading, RunLines } from './mark-runs.ts';
import { ownText } from './placed-lines.ts';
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
  /** The lines of the items that went from the stretch, and that the file has at no other place. */
  kept: PlacedLine[];
  /** Whether the file has a line of the format at another place. */
  isMoved: boolean;
  /** Whether the file has a line of the format once more than the format writes it. */
  isMore: boolean;
  /** The stretch between the lines above and below that are the same, in the compile. */
  was: BlockPlace;
  /** The same stretch in the file. */
  now: BlockPlace;
}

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

/** The lines of the items that went in a run, where no line of the file there has their text. */
function keptLines(aligned: AlignedFile, { from, to, came }: RunLines): PlacedLine[] {
  const { was, now, steps } = aligned;
  const there = came.map((at) => now[at]!.words);
  return steps.slice(from, to).flatMap((step) => {
    if (step.kind === 'came' || !isOther(aligned, step) || !was[step.was]!.isOwn) {
      return [];
    }
    const line = was[step.was]!;
    const own = ownText(line);
    const place = there.findIndex((words) =>
      own === line.words ? words === own : words.includes(own),
    );
    there.splice(place, place < 0 ? 0 : 1);
    return place < 0 ? [line] : [];
  });
}

/** The places in the compile of the lines of some steps. */
const placed = (steps: readonly LineStep[]): number[] =>
  steps.flatMap((step) => ('was' in step ? [step.was] : []));

/**
 * What a run says of some marks of the format, where its lines can be those. Its stretch in each text
 * starts and ends at the nearest line of that text, since a line beside the run can be in one text alone.
 */
function markOf(
  { compiled, text, aligned }: Reading,
  { run, marks, isMoved, isMore }: MarkRun,
): ChangedMark {
  const { was, now, steps } = aligned;
  const wasIn = (some: readonly LineStep[]) =>
    some.flatMap((step) => ('was' in step ? [was[step.was]!] : []));
  const nowIn = (some: readonly LineStep[]) =>
    some.flatMap((step) => ('now' in step ? [now[step.now]!] : []));
  const [above, below] = [steps.slice(0, run.from), steps.slice(run.to)];
  const own = steps
    .slice(run.from, run.to)
    .flatMap((step) => ('was' in step && was[step.was]!.isOwn ? [step.was] : []));
  // A line that the file has once more says nothing of its place, so the line above it does, or the one below.
  const beside = [...placed(above).slice(-1), ...placed(below)].slice(0, 1);
  const places = [...(isMore ? beside : marks), ...own].toSorted((a, b) => a - b);
  return {
    marks: marks.map((at) => was[at]!),
    lines: run.came.map((at) => now[at]!),
    elsewhere: [],
    kept: keptLines(aligned, run),
    items: [...new Set(places.flatMap((at) => itemsBeside(was, at)))],
    isMoved,
    isMore,
    was: between(compiled.text, wasIn(above).at(-1), wasIn(below)[0]),
    now: between(text, nowIn(above).at(-1), nowIn(below)[0]),
  };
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
    return { ...mark, elsewhere, kept: mark.kept.filter((line) => !elsewhere.includes(line)) };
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
  const reading = { compiled, text, aligned };
  const all = markRuns(reading).map((each) => markOf(reading, each));
  return withElsewhere(aligned, all);
}

/** What says why lines stay out that can be lines of the format, as the file and the compile have them. */
export interface MaybeMark {
  /** The lines that the format writes. */
  was: readonly string[];
  /** The lines that the file has. */
  now: readonly string[];
  /** The text of the items that went from there, and that the project keeps. */
  kept: readonly string[];
  /** Whether the file has a line of the format at another place. */
  isMoved: boolean;
  /** Whether the file has a line of the format once more than the format writes it. */
  isMore: boolean;
}

/** The words of the lines that can be lines of the format, and of those. */
export const wordsOfMark = ({ marks, lines, kept, isMoved, isMore }: ChangedMark) => ({
  was: marks.map(({ words, layout, isOwn }) => (isOwn ? layout.trim() : words)),
  now: lines.map(({ words }) => words),
  kept: kept.map(ownText),
  isMoved,
  isMore,
});

/** Lines in quotes, as one list. */
const quoted = (lines: readonly string[]) => lines.map((line) => `"${line}"`).join(', ');

/** What lines can be that stand where the format writes other ones, or writes them not at all. */
function canBe({ was, now, isMoved, isMore }: MaybeMark): string {
  const words = quoted([...new Set(was)]);
  if (isMore) {
    return `The file has ${words} once more than the format writes it. So ${quoted(now)} can be a new section, or text of an item`;
  }
  if (isMoved) {
    return `The format writes ${words} at another place than the file has it. So ${quoted(now)} can be text that the format writes, or text of an item`;
  }
  return `The format writes ${quoted(was)} there, and the file has ${quoted(now)} in its place. ${now.length === 1 ? 'That' : 'Those'} can be the text of the format with other words, or text of an item`;
}

/** Why lines stay out that can be lines of the format. */
export function maybeMarkText(mark: MaybeMark): string {
  const { now, kept, isMore } = mark;
  const them = now.length === 1 ? 'it' : 'them';
  const lacks =
    kept.length === 0
      ? ''
      : ` The file lacks ${quoted(kept)}, which ${kept.length === 1 ? 'stays' : 'stay'} in the project.`;
  const toAdd = isMore ? ' To add a section, add an item in the project.' : '';
  return `${canBe(mark)}, and nothing tells which.${lacks}${toAdd} To change what the format writes, change its section layout or its separator. To take ${them} in as text, put ${them} in the item in the project.`;
}
