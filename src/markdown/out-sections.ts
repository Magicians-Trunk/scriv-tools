/**
 * The part of a file that is the text of items which the compile leaves out. Its changes stay out, so the
 * file reads there as the compile would have it.
 */
import type { ChangedMark } from '../compile/changed-marks.ts';
import { placesIn } from '../compile/file-sections.ts';
import type { AlignedFile } from '../compile/file-sections.ts';
import type { PlacedLine } from '../compile/placed-lines.ts';
import type { UnsureLoss } from '../compile/unsure-places.ts';
import { plainOf, readAlone } from './block-words.ts';
import type { HeldReading } from './block-words.ts';
import { leftOutPart } from './left-out-parts.ts';
import type { LeftOutItem, LeftOutPart } from './left-out-parts.ts';

/** A change to a text: what goes at a place of it. */
interface TextEdit {
  start: number;
  end: number;
  text: string;
}

/** A text with changes made, each at a place of its own. */
function withTextEdits(text: string, edits: readonly TextEdit[]): string {
  let [written, from] = ['', 0];
  for (const { start, end, text: put } of edits.toSorted((a, b) => a.start - b.start)) {
    written += text.slice(from, start) + put;
    from = end;
  }
  return written + text.slice(from);
}

/**
 * A file's text without some of its lines, each with the empty lines above it. A line that took the
 * place of one of the compile is that one again.
 */
export function withoutLines(
  text: string,
  { was, now, steps }: AlignedFile,
  out: ReadonlySet<number>,
): string {
  const before = new Map(
    steps.flatMap((step): [number, string][] =>
      step.kind === 'changed' ? [[step.now, was[step.was]!.words]] : [],
    ),
  );
  const edits: TextEdit[] = [];
  const goes = (at: number) => out.has(at) && !before.has(at);
  const words = now.flatMap(({ isBreak }, at) => (isBreak ? [] : [at]));
  for (const [nth, at] of words.entries()) {
    const line = now[at]!;
    if (out.has(at) && !goes(at)) {
      edits.push({ start: line.start, end: line.end, text: before.get(at)! });
    }
    if (!goes(at) || (nth > 0 && goes(words[nth - 1]!))) {
      continue;
    }
    // The lines that go side by side, with the empty lines above them, or below them at the start.
    const next = words.slice(nth).find((each) => !goes(each));
    const last = words.findLast((each) => next === undefined || each < next)!;
    const above = words[nth - 1];
    edits.push({
      start: above === undefined ? line.start : now[above]!.end,
      end: above === undefined && next !== undefined ? now[next]!.start : now[last]!.end,
      text: '',
    });
  }
  return withTextEdits(text, edits);
}

/** A file's text with lines that went from it again, each after the line that stood above it. */
export function withLosses(
  text: string,
  compiled: string,
  { was, now }: AlignedFile,
  losses: readonly UnsureLoss[],
): string {
  return withTextEdits(
    text,
    losses.map(({ from, to, above }) => {
      const at = above === undefined ? 0 : now[above]!.end;
      const start = above === undefined ? 0 : was[from - 1]!.end;
      const end = above === undefined ? was[to + 1]!.start : was[to]!.end;
      return { start: at, end: at, text: compiled.slice(start, end) };
    }),
  );
}

/** A file's text with the lines of the format as the compile has them, where it has others that can be those. */
export const withMarks = (
  text: string,
  compiled: string,
  marks: readonly Pick<ChangedMark, 'was' | 'now' | 'elsewhere'>[],
): string =>
  withTextEdits(
    text,
    marks.map(({ was, now, elsewhere }) => {
      let [kept, from] = ['', was.start];
      for (const line of elsewhere) {
        kept += compiled.slice(from, line.start).trimEnd();
        from = line.end;
      }
      return { ...now, text: kept + compiled.slice(from, was.end) };
    }),
  );

/** The lines of one section of an item that the compile leaves out, in both texts. */
interface OutSection {
  item: string;
  was: PlacedLine[];
  now: number[];
}

/** The sections of the items that the compile leaves out, where the file has some of them. */
function outSections(aligned: AlignedFile, leftOut: ReadonlyMap<string, unknown>): OutSection[] {
  const { was, now, steps } = aligned;
  const places = placesIn(aligned);
  const sections = new Map<number, OutSection>();
  for (const step of steps) {
    const line = step.kind === 'came' ? places[step.now] : was[step.was];
    if (line?.item !== undefined && leftOut.has(line.item)) {
      const { item, section } = line;
      const held = sections.get(section) ?? { item, was: [], now: [] };
      if (step.kind !== 'came') {
        held.was.push(line);
      }
      if ('now' in step && !now[step.now]!.isBreak) {
        held.now.push(step.now);
      }
      sections.set(section, held);
    }
  }
  return [...sections.values()];
}

/** The text from the first line to the last of some. */
const spanOfLines = (text: string, lines: readonly { start: number; end: number }[]): string =>
  text.slice(lines[0]!.start, lines.at(-1)!.end);

/** The change that puts lines of the compile, which the file has none of, after the line above them. */
function putBack(
  compiled: string,
  { was, now, steps }: AlignedFile,
  lines: readonly PlacedLine[],
): TextEdit {
  const [from, to] = [was.indexOf(lines[0]!), was.indexOf(lines.at(-1)!)];
  const at = steps.findIndex((step) => 'was' in step && step.was === from);
  const above = steps.slice(0, at).findLast((step) => 'now' in step);
  if (from === 0 || above === undefined) {
    const end = was[to + 1]?.start ?? was[to]!.end;
    return { start: 0, end: 0, text: compiled.slice(was[from]!.start, end) };
  }
  const place = now[above.now]!.end;
  return { start: place, end: place, text: compiled.slice(was[from - 1]!.end, was[to]!.end) };
}

/**
 * A file with the text of each item that the compile leaves out as the compile would have it, and what
 * the file has there.
 */
export function withOutSections(
  held: HeldReading,
  file: string,
  compiled: string,
  text: string,
  aligned: AlignedFile,
  items: readonly LeftOutItem[],
): { text: string; leftOut: LeftOutPart[] } {
  const byId = new Map(items.map((item) => [item.id, item]));
  const edits: TextEdit[] = [];
  const parts = new Map<string, { was: string[]; now: string[] }>();
  const read = (part: string) => readAlone(held, file, part).map(plainOf);
  for (const { item, was, now } of outSections(aligned, byId)) {
    const lines = now.map((at) => aligned.now[at]!);
    const wrote = spanOfLines(compiled, was);
    if (lines.length === 0) {
      // The file has another part of the item, such as a footnote, and none of these lines.
      edits.push(putBack(compiled, aligned, was));
      continue;
    }
    const has = spanOfLines(text, lines);
    const part = parts.get(item) ?? { was: [], now: [] };
    part.was.push(...read(wrote));
    part.now.push(...read(has));
    parts.set(item, part);
    if (wrote !== has) {
      edits.push({ start: lines[0]!.start, end: lines.at(-1)!.end, text: wrote });
    }
  }
  return {
    text: withTextEdits(text, edits),
    leftOut: [...parts].map(([id, { was, now }]) => leftOutPart(byId.get(id)!, was, now)),
  };
}
