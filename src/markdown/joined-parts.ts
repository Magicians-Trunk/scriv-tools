/**
 * The text of an item that the compile leaves out, where a single return joins it to the text of the
 * item beside it. The compile writes the return as a line break, so the file has the two in one
 * paragraph, and the lines alone tell them apart.
 */
import { plainOf, readAlone } from './block-words.ts';
import type { HeldReading } from './block-words.ts';
import { paragraphsOf, wordsOf } from './left-out-parts.ts';
import type { LeftOutItem, LeftOutPart } from './left-out-parts.ts';

/** What ends a line of a file: empty lines, or a line break with the spaces that Markdown needs. */
const LINE_END = /(?:[ \t]*\n){2,}| {2,}\n/g;

/** A line break between two lines of one Markdown block. */
const LINE_BREAK = / {2,}\n/;

/** A part of a file between two line ends. */
interface Line {
  start: number;
  end: number;
  words: string;
  /** What stands after it, up to the next part. */
  gap: string;
}

/** Whether a line break alone stands after a part. */
const isBroken = (line: Line | undefined): boolean =>
  line !== undefined && line.gap.endsWith(' \n');

/** A file without the text of the items that the compile leaves out, where a line break joins it. */
export interface PartedFile {
  text: string;
  /** The items whose text went from the file. */
  joined: LeftOutItem[];
  /** The first line that holds a part of such an item's text, beside other text. */
  stuck?: string;
}

/** The parts of a file, with their words. */
function linesOf(held: HeldReading, file: string, text: string): Line[] {
  const ends = [...text.trimEnd().matchAll(LINE_END)];
  return [...ends, undefined].map((found, at) => {
    const before = ends[at - 1];
    const start = before === undefined ? 0 : before.index + before[0].length;
    const end = found?.index ?? text.trimEnd().length;
    const texts = readAlone(held, file, text.slice(start, end)).map(plainOf);
    return { start, end, words: wordsOf(texts.join(' ')), gap: found?.[0] ?? '' };
  });
}

/** Parts side by side, by the places of the first and the last. */
interface Run {
  from: number;
  to: number;
}

/** Each run of parts that holds some paragraphs and no other words. */
function runsOf(lines: readonly Line[], paragraphs: readonly string[]): Run[] {
  const words = paragraphs.join(' ');
  return lines.flatMap((_, from): Run[] => {
    let held = '';
    for (let to = from; to < lines.length && words.startsWith(held); to += 1) {
      held += `${to === from ? '' : ' '}${lines[to]!.words}`;
      if (held === words) {
        return [{ from, to }];
      }
    }
    return [];
  });
}

/** The parts of a file, and those of its compile. */
interface BothLines {
  now: Line[];
  was: Line[];
}

/**
 * The parts of a file that hold some paragraphs, with a line break on a side. None where the compile
 * has those words as often, which are the text of another item then.
 */
function joinedRun({ now, was }: BothLines, paragraphs: readonly string[]): Run | undefined {
  const runs = paragraphs.length === 0 ? [] : runsOf(now, paragraphs);
  const isHeld = ({ from, to }: Run) =>
    was.some(
      (_, at) =>
        was[at - 1]?.words === now[from - 1]?.words &&
        was[at + to - from + 1]?.words === now[to + 1]?.words &&
        now.slice(from, to + 1).every(({ words }, next) => words === was[at + next]?.words),
    );
  return runs.length <= runsOf(was, paragraphs).length
    ? undefined
    : runs.find((run) => (isBroken(now[run.from - 1]) || isBroken(now[run.to])) && !isHeld(run));
}

/**
 * The parts of a file that hold the first or the last paragraphs of an item, beside other text. Where
 * the rest of the item stands right beside them with words of its layout, they are in its own section.
 */
function partOf(lines: BothLines, paragraphs: readonly string[]): Run | undefined {
  const wordsAt = (at: number) => lines.now[at]?.words ?? '';
  for (let at = 1; at < paragraphs.length; at += 1) {
    const [first, last] = [paragraphs.slice(0, at), paragraphs.slice(at)];
    const start = joinedRun(lines, first);
    if (start !== undefined && !wordsAt(start.to + 1).startsWith(last[0]!)) {
      return start;
    }
    const end = joinedRun(lines, last);
    if (end !== undefined && !wordsAt(end.from - 1).endsWith(first.at(-1)!)) {
      return end;
    }
  }
  return undefined;
}

/**
 * A file without some parts side by side. What stands after the part above them stays, since the end of
 * that text says what the compile writes before the next one.
 */
function without(text: string, lines: readonly Line[], { from, to }: Run): string {
  const [above, below] = [lines[from - 1], lines[to + 1]];
  const start = above === undefined ? 0 : above.end;
  if (below === undefined) {
    return text.slice(0, start) + text.slice(lines[to]!.end);
  }
  return text.slice(0, start) + (above?.gap ?? '') + text.slice(below.start);
}

/**
 * A file without the text of the items that the compile leaves out, where a line break joins it to
 * other text. Where the file has a part of such an item's text so, nothing tells whose the rest is.
 *
 * @param held - What the comparison reads.
 * @param file - The file's path from the folder.
 * @param compiled - The text that the project compiles to the file now.
 * @param markdown - The file's text.
 * @param leftOut - The items that keep the file's path, and that the compile leaves out.
 */
export function withoutJoined(
  held: HeldReading,
  file: string,
  compiled: string,
  markdown: string,
  leftOut: readonly LeftOutItem[],
): PartedFile {
  const joined: LeftOutItem[] = [];
  let text = markdown;
  // Where each paragraph goes on its own line, the lines of a block compare one by one.
  const isCompared = held.writing.ownLines(undefined) || compiled === markdown;
  for (const item of isCompared ? [] : leftOut) {
    if (!LINE_BREAK.test(text)) {
      break;
    }
    const lines = { now: linesOf(held, file, text), was: linesOf(held, file, compiled) };
    const paragraphs = paragraphsOf(item);
    const run = joinedRun(lines, paragraphs);
    const part = run ?? partOf(lines, paragraphs);
    if (run !== undefined) {
      text = without(text, lines.now, run);
      joined.push(item);
    } else if (part !== undefined) {
      const { start, end } = lines.now[part.from]!;
      return { text: markdown, joined: [], stuck: text.slice(start, end) };
    }
  }
  return { text, joined };
}

/** What a second ingest says of the items that the compile leaves out, with those that `withoutJoined` found. */
export const withJoined = (
  named: readonly LeftOutPart[],
  { joined }: PartedFile,
): LeftOutPart[] => [...named, ...joined.map((item) => ({ item, other: [], gone: [] }))];
