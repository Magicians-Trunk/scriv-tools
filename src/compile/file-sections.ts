/** Which part of a file each section of its compile is now. */
import type { BoundText } from '../rtf/bound-text.ts';
import { alignedLines, likeness } from './aligned-lines.ts';
import type { LineStep } from './aligned-lines.ts';
import { goneWords, isFrom } from './gone-words.ts';
import { HASHES, linesIn, placedLines } from './placed-lines.ts';
import type { FileLine, PlacedLine } from './placed-lines.ts';
import { endsBelowBlocks, withWholeBlocks } from './repeated-layouts.ts';

/** The lines of a compile and of the file, and what became of each. */
export interface AlignedFile {
  was: readonly PlacedLine[];
  now: readonly FileLine[];
  steps: readonly LineStep[];
}

/** A text that a compiled file was read beside. */
interface ReadBeside {
  text: string;
  aligned: AlignedFile;
}

/** The last texts that each compiled file was read beside, from the last one. Many steps read the same ones. */
const lastRead = new WeakMap<BoundText, readonly ReadBeside[]>();

/** How many of those texts each file keeps: the file now, and the project's compiles of its changes. */
const KEPT = 3;

/** The lines of a compiled file beside those of the file now. */
export function alignedFile(
  marked: BoundText,
  text: string,
  canLack?: ReadonlySet<string>,
): AlignedFile {
  const last = lastRead.get(marked) ?? [];
  const read = canLack === undefined ? last.find((each) => each.text === text) : undefined;
  const was = last[0]?.aligned.was ?? placedLines(marked);
  const now = read?.aligned.now ?? linesIn(text);
  const aligned =
    read?.aligned ?? withWholeBlocks({ was, now, steps: alignedLines(was, now, canLack) });
  if (canLack === undefined) {
    const others = last.filter((each) => each.text !== text);
    lastRead.set(marked, [{ text, aligned }, ...others].slice(0, KEPT));
  }
  return aligned;
}

/** Whether a line is the line break between two sections. */
export const isBetween = (line: PlacedLine): boolean => line.isBetween;

/** Whether a line is the gap between two sections: that line break, or more than one empty line. */
const isGap = ({ isBreak, item }: PlacedLine): boolean => isBreak && item === undefined;

/** The lines of the file that came right above a place in the steps, in order. */
function cameAbove(steps: readonly LineStep[], at: number): number[] {
  const above = steps.slice(0, at).findLastIndex(({ kind }) => kind !== 'came');
  return steps
    .slice(above + 1, at)
    .filter((step) => step.kind === 'came')
    .map((step) => step.now);
}

/**
 * The lines that came right above a section and that went from it, as where a person moves a paragraph to
 * its top, each with a line of that section. The lines below such a line are of the section too.
 */
function broughtBelow(aligned: AlignedFile): Map<number, PlacedLine> {
  const { was, now, steps } = aligned;
  const below = steps.flatMap((step, at) =>
    'was' in step && steps[at - 1]?.kind === 'came' ? [{ step, at }] : [],
  );
  if (below.length === 0) {
    return new Map();
  }
  const starts = plainStarts(was);
  const gone = goneWords(aligned);
  return new Map(
    below.flatMap(({ step, at }): [number, PlacedLine][] => {
      if (!starts.has(step.was)) {
        return [];
      }
      const start = was[step.was]!;
      const came = cameAbove(steps, at);
      const first = came.findIndex((line) => isFrom(now[line]!.words, gone.get(start.section)));
      return first < 0 ? [] : came.slice(first).map((line) => [line, start]);
    }),
  );
}

/**
 * The line of the compile whose section each line of the file is in. A line that came is in the section
 * above it, or in the one below it where it stands past the line break between the two, or went from it.
 *
 * @param aligned - The file beside its compile.
 * @param takesPlaces - Whether a line that came right above a line that went is in the section of that line,
 *   and one below text of no item in the section after that text.
 */
export function placesIn(aligned: AlignedFile, takesPlaces = false): (PlacedLine | undefined)[] {
  const { was, now, steps } = aligned;
  const brought = broughtBelow(aligned);
  const places: (PlacedLine | undefined)[] = now.map(() => undefined);
  const there = steps.filter(({ kind }) => kind !== 'absent');
  const lineOf = (step: LineStep) => (step.kind === 'came' ? undefined : was[step.was]);
  let above: PlacedLine | undefined;
  for (const [at, step] of there.entries()) {
    if (step.kind !== 'came') {
      above = lineOf(step);
      if ('now' in step) {
        places[step.now] = above;
      }
      continue;
    }
    const next = there.slice(at).find((each) => each.kind !== 'came');
    const isInPlace = takesPlaces && !now[step.now]!.isBreak;
    const isBelow =
      above === undefined ||
      isBetween(above) ||
      (isInPlace && (next?.kind === 'gone' || above.item === undefined));
    const below = isBelow
      ? there
          .slice(at)
          .map(lineOf)
          .find((line) => line !== undefined && !isBetween(line))
      : undefined;
    places[step.now] = brought.get(step.now) ?? below ?? above;
  }
  return places;
}

/** The spaces and the line end of a line break. */
const BREAK_SPACES = /^( {2,})\n/;

/**
 * A file with each line break between two sections as an empty line of as many characters, as the
 * compile has them. So each place in the one is the same place in the other.
 *
 * @param marked - The compile, with its sections apart.
 * @param text - The file.
 */
export function withPartedBreaks(marked: BoundText, text: string): string {
  if (text === marked.text) {
    return text;
  }
  const aligned = alignedFile(marked, text);
  const { was, now, steps } = aligned;
  const places = placesIn(aligned);
  // A line break stands between two sections too where the last block of the one went or came.
  const isBorder = (at: number) => {
    const [above, below] = [places[at - 1], places[at + 1]];
    return (
      above?.item !== undefined && below?.item !== undefined && above.section !== below.section
    );
  };
  let [parted, from] = ['', 0];
  for (const step of steps) {
    if (!('now' in step) || !now[step.now]!.isBreak) {
      continue;
    }
    if (step.kind === 'same' ? isBetween(was[step.was]!) : isBorder(step.now)) {
      const { start, end } = now[step.now]!;
      const spaces = BREAK_SPACES.exec(text.slice(start, end))?.[1];
      if (spaces !== undefined) {
        parted += `${text.slice(from, start)}\n${spaces.slice(1)}\n`;
        from = start + spaces.length + 1;
      }
    }
  }
  return parted + text.slice(from);
}

/** Where a section starts, in the compile and in the file. */
export interface SectionCut {
  was: number;
  now: number;
}

/** The lines of a compile that start a section with no heading, which Markdown can't tell from the one above. */
function plainStarts(was: readonly PlacedLine[]): Set<number> {
  const starts = new Set<number>();
  let above: PlacedLine | undefined;
  for (const [at, line] of was.entries()) {
    if (line.item !== undefined && !line.isBreak) {
      const isNew = above !== undefined && above.section !== line.section;
      if (isNew && !line.isTitle && !HASHES.test(line.words)) {
        starts.add(at);
      }
      above = line;
    }
  }
  return starts;
}

/**
 * The first of the lines that came above the start of a section and that are of it, if there is one. Those
 * stand below a line break above the section, or in the place of what its layout writes first, or they
 * went from the section.
 */
function firstBelow(
  steps: readonly LineStep[],
  { was, now }: Pick<AlignedFile, 'was' | 'now'>,
  at: number,
  brought: ReadonlyMap<number, PlacedLine>,
): number | undefined {
  const start = steps[at]!;
  const isLayouts = start.kind === 'gone' && !was[start.was]!.isOwn;
  // The section is not the first one, so a line of the compile stands above it.
  const above = steps.slice(0, at).findLastIndex(({ kind }) => kind !== 'came');
  const came = cameAbove(steps, at);
  const end =
    start.kind === 'gone' ? came.findLastIndex((line) => !now[line]!.isBreak) + 1 : undefined;
  const top = came.slice(0, end).findLastIndex((line) => now[line]!.isBreak);
  const step = steps[above]!;
  const isGapAbove = 'was' in step && 'now' in step && isGap(was[step.was]!);
  const isBelow = top >= 0 || isLayouts || isGapAbove;
  return came.find((line, nth) => brought.has(line) || (isBelow && nth === top + 1));
}

/** Whether a line came beside a step, among the lines that went or came there. */
function hasCameBeside(steps: readonly LineStep[], at: number): boolean {
  return [steps.slice(0, at).toReversed(), steps.slice(at)].some(
    (side) => side.find(({ kind }) => kind !== 'gone')?.kind === 'came',
  );
}

/** Whether a section has other words where the whole one above it went, so that the words can be of both. */
function isOfBoth({ was, now, steps }: AlignedFile, at: number): boolean {
  const step = steps[at]!;
  const isOther =
    step.kind === 'changed'
      ? likeness(was[step.was]!.words, now[step.now]!.words) === 0
      : step.kind === 'gone' && hasCameBeside(steps, at);
  if (!isOther) {
    return false;
  }
  const before = steps
    .slice(0, at)
    .flatMap((each) => (each.kind === 'came' ? [] : [{ kind: each.kind, line: was[each.was]! }]));
  const last = before.at(-1);
  if (last?.kind === 'same' && isBetween(last.line)) {
    return false;
  }
  const above = before.findLast(({ line }) => line.item !== undefined)?.line.section;
  const own = before.filter(({ line }) => line.section === above);
  return own.length > 0 && own.every(({ kind }) => kind === 'gone');
}

/**
 * The places where a section with no heading starts, in order. The text on each side of one is of its own
 * sections alone. So is the text on each side of the last line of a layout that stands below the same line of
 * a person's block.
 *
 * @param marked - The compile.
 * @param text - The file, as `withPartedBreaks` gives it.
 */
export function sectionCuts(marked: BoundText, text: string): SectionCut[] {
  const aligned = alignedFile(marked, text);
  const { was, now, steps } = aligned;
  const starts = plainStarts(was);
  const cuts: SectionCut[] = [];
  const brought = broughtBelow(aligned);
  let next = text.length;
  for (const [at, step] of [...steps.entries()].toReversed()) {
    next = 'now' in step ? now[step.now]!.start : next;
    if ('was' in step && starts.has(step.was) && !isOfBoth(aligned, at)) {
      const first = firstBelow(steps, aligned, at, brought);
      cuts.unshift({
        was: was[step.was]!.start,
        now: first === undefined ? next : now[first]!.start,
      });
    }
  }
  return [...cuts, ...endsBelowBlocks(aligned)].toSorted((a, b) => a.was - b.was);
}
