/**
 * The sections of a file that have none of the text that their layout writes, such as a file that came in
 * before its layout had any. New lines there are text of the item, and no changed lines of the layout.
 */
import type { AlignedFile } from './file-sections.ts';
import { edgeWord } from './line-words.ts';
import type { MarkRun } from './mark-runs.ts';
import type { PlacedLine } from './placed-lines.ts';

/** Whether a line has text of a section layout, and is no title. */
const isLayout = ({ item, layout, isBreak, isTitle }: PlacedLine) =>
  item !== undefined && !isBreak && !isTitle && layout.trim() !== '';

/**
 * The places of the lines that the layout of each section writes. None for a layout that writes on a line of
 * the text, since that line with other words can be either.
 */
function layoutLines(was: readonly PlacedLine[]): number[][] {
  const sections = Map.groupBy(was.keys(), (at) => was[at]!.section);
  return [...sections.values()]
    .map((lines) => lines.filter((at) => isLayout(was[at]!)))
    .filter((marks) => marks.length > 0 && !marks.some((at) => was[at]!.isOwn));
}

/** How many lines of a run are more than those of the items there, so that each can be a line of a layout. */
function spareLines({ was, steps }: AlignedFile, { run }: MarkRun): number {
  const own = steps.slice(run.from, run.to).filter((step) => 'was' in step && was[step.was]!.isOwn);
  return Math.max(0, run.came.length - own.length);
}

/** Whether a line of a run starts with the first word of a line of the layout, as `::: info` does with `::: note`. */
function isLikeMark({ was, now }: AlignedFile, marks: readonly number[], { run }: MarkRun) {
  const starts = new Set(marks.map((at) => edgeWord(was[at]!.words, true)));
  return run.came.some((line) => starts.has(edgeWord(now[line]!.words, true)));
}

/**
 * The places in the compile of the lines of layouts that a file never had. A section lacks its layout where
 * all of its text went, no line there starts as it does, and the new lines are too few to be all of it with
 * other words.
 */
export function lackingLayouts(aligned: AlignedFile, runs: readonly MarkRun[]): Set<number> {
  const { was, steps } = aligned;
  const lost = new Set(
    steps.flatMap((step) => (step.kind === 'gone' || step.kind === 'absent' ? [step.was] : [])),
  );
  const lacking = layoutLines(was).filter((marks) => {
    const beside = runs.filter((run) => run.marks.some((mark) => marks.includes(mark)));
    const spare = beside.reduce((count, run) => count + spareLines(aligned, run), 0);
    return (
      marks.every((mark) => lost.has(mark)) &&
      spare < marks.length &&
      !beside.some((run) => run.isMoved || isLikeMark(aligned, marks, run))
    );
  });
  return new Set(lacking.flat());
}
