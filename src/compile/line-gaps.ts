/** The places where the compile of a file has more or fewer empty lines than the file. */
import { changedStretches } from '../compare/align.ts';
import type { UncompiledChange } from './change-set.ts';
import { TABLE_END } from './table-end.ts';

/** A place where the compile has other empty lines than the file. */
export interface LineGap {
  /** The line of the file that stands under the empty lines. */
  text: string;
  /** Where that line starts in the file. */
  start: number;
  /** How many empty lines the file has there. */
  inFile: number;
  /** How many empty lines the compile writes there. */
  written: number;
}

/** A line of a quote with its marks alone, which is no empty line. */
const QUOTE_MARKS = /^[>\s]+$/;

/** The lines of a text that have words, each with how many empty lines stand above it. */
function wordLines(text: string) {
  const found: { text: string; start: number; above: number }[] = [];
  let [start, above] = [0, 0];
  for (const line of text.split('\n')) {
    if (line.trim() === '') {
      above += 1;
    } else if (!QUOTE_MARKS.test(line)) {
      found.push({ text: line.trimEnd(), start, above });
      above = 0;
    }
    start += line.length + 1;
  }
  return found;
}

/**
 * Each place where the compile of a file has more or fewer empty lines than the file. A place stands
 * between two lines that the compile has side by side too, or above the first line. Where as many
 * lines stand in the place of others, each is the one at its place.
 *
 * @param now - The file's text.
 * @param compiled - The compile's text of the file.
 */
export function lineGaps(now: string, compiled: string): LineGap[] {
  const [lines, others] = [wordLines(now), wordLines(compiled)];
  const hunks = changedStretches(
    lines.map(({ text }) => text),
    others.map(({ text }) => text),
    () => 1,
  ).filter(({ start, end, nowStart, nowEnd }) => end - start !== nowEnd - nowStart);
  return lines.flatMap(({ text, start, above }, at) => {
    const before = hunks.findLast((hunk) => hunk.start <= at);
    // A line in such a stretch, or right under it, stands under another line in the compile.
    if (before !== undefined && at <= before.end) {
      return [];
    }
    const written = others[at + (before === undefined ? 0 : before.nowEnd - before.end)]!.above;
    return written === above ? [] : [{ text, start, inFile: above, written }];
  });
}

/** How many empty lines, in words. */
const counted = (lines: number) =>
  lines === 0 ? 'no empty line' : `${lines} empty ${lines === 1 ? 'line' : 'lines'}`;

/** What to say of a place where the compile has other empty lines than a file. */
export const gapWords = ({ text, inFile, written }: LineGap): string =>
  `The compile writes ${counted(written)} above "${text.trim()}", and the file has ${counted(inFile)} there.`;

/** A compiled file, with what the project compiles to it before and after the changes. */
export interface FileTexts {
  /** The file's text now. */
  text: string;
  before: string;
  after: string;
}

/** Whether a place stands right above a block that came or changed, or right under it. */
const isBeside = (text: string, { start }: LineGap, { now }: UncompiledChange): boolean =>
  now !== undefined &&
  (now.start === start || (now.end <= start && text.slice(now.end, start).trim() === ''));

/** The places beside the changes, and those that the project did not have before them. */
function placesOf(
  { text, before, after }: FileTexts,
  changes: readonly UncompiledChange[],
): LineGap[] {
  const had = lineGaps(text, before);
  return lineGaps(text, after).filter(
    (gap) =>
      changes.some((change) => isBeside(text, gap, change)) ||
      !had.some(({ start, written }) => start === gap.start && written === gap.written),
  );
}

/**
 * The changes of a file, where each says at which places after it the compile writes more or fewer
 * empty lines than the file has. A place that the project had before, and that no change is beside, is
 * none of them.
 *
 * @param changes - The changes of the file, in reading order.
 * @param texts - The file and its compiles.
 */
export function withLinesNamed(
  changes: readonly UncompiledChange[],
  texts: FileTexts,
): UncompiledChange[] {
  const taken = changes.filter(({ noMapBack }) => noMapBack === undefined);
  const said = new Map<UncompiledChange, string[]>();
  const tables = new Set<UncompiledChange>();
  // A report gives the changes of one new document as the first of them.
  const named = taken.filter(
    ({ document }, at) =>
      document === undefined || taken.findIndex((each) => each.document === document) === at,
  );
  for (const gap of placesOf(texts, taken)) {
    const change =
      named.findLast(({ now }) => now !== undefined && now.start < gap.start) ?? named[0];
    if (change === undefined) {
      continue;
    }
    // The line on a table at the end of an item says why one empty line more is there.
    const isSaid =
      !tables.has(change) &&
      gap.written === gap.inFile + 1 &&
      change.otherwise?.includes(TABLE_END) === true;
    if (isSaid) {
      tables.add(change);
    } else {
      said.set(change, [...(said.get(change) ?? []), gapWords(gap)]);
    }
  }
  return changes.map((change) => {
    const lines = said.get(change);
    return lines === undefined
      ? change
      : { ...change, otherwise: [...(change.otherwise ?? []), ...lines] };
  });
}
