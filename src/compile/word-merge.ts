/**
 * The stretches of a file that a person and the tools after Write changed, over one base: the file
 * as the whole compile wrote it. The base lines up with the file first, and with Write's text on
 * its own, so each stretch is the person's, the tools', or both.
 */
import { alignWords, changedStretches, wordRuns } from '../compare/align.ts';
import type { WordHunk } from '../compare/align.ts';
import type { BlockPlace } from './compiled-changes.ts';

/** A stretch of the base, with the changes of the person's and of the tools' that touch in it. */
export interface Cluster extends BlockPlace {
  /** The person's changes, from the base to the file. */
  own: WordHunk[];
  /** The tools' changes, from the base back to Write's text. */
  tool: WordHunk[];
}

/** Each line of a text, with its line end and the empty lines after it. */
const LINES = /[^\n]*\n+|[^\n]+$/g;

const linesOf = (text: string): string[] => Array.from(text.matchAll(LINES), ([line]) => line);

/**
 * The stretches of two texts that differ, by their words. Lines that read the same line up first,
 * and the words between them after, so a paragraph that split or joined another keeps its words.
 */
export function textHunks(was: string, now: string): WordHunk[] {
  const lines = changedStretches(linesOf(was), linesOf(now), ({ length }) => length);
  return lines.flatMap((line) =>
    alignWords(was.slice(line.start, line.end), now.slice(line.nowStart, line.nowEnd)).map(
      ({ start, end, nowStart, nowEnd }) => ({
        start: line.start + start,
        end: line.start + end,
        nowStart: line.nowStart + nowStart,
        nowEnd: line.nowStart + nowEnd,
      }),
    ),
  );
}

/** Whether two stretches of the base touch. One with no words touches at its edges too. */
export const touch = (one: BlockPlace, other: BlockPlace) =>
  one.start === one.end || other.start === other.end
    ? one.start <= other.end && other.start <= one.end
    : one.start < other.end && other.start < one.end;

/** The spaces between two words of a line, and any gap between two words. */
const SPACES = /^ +$/;
const GAP = /^\s*$/;

const WORD = /[\p{L}\p{N}]/u;

/** Whether one of two changes only takes words out or puts words in, and the other the reverse. */
function isSwap(base: string, now: string, ...both: [WordHunk, WordHunk]): boolean {
  const words = both.map(({ start, end, nowStart, nowEnd }) => ({
    was: WORD.test(base.slice(start, end)),
    is: WORD.test(now.slice(nowStart, nowEnd)),
  }));
  return (
    words.some(({ was, is }) => was !== is) &&
    words.some(({ was }) => was) &&
    words.some(({ is }) => is)
  );
}

/**
 * The changes from a base to a text, with those that only spaces part as one, where `others`
 * leaves the spaces. So is one that puts words in beside a gap where another takes words out, which
 * is one change.
 */
export function joinedHunks(
  base: string,
  now: string,
  others: readonly WordHunk[] = [],
): WordHunk[] {
  const joined: WordHunk[] = [];
  for (const hunk of textHunks(base, now)) {
    const last = joined.at(-1);
    const between = { start: last?.end ?? 0, end: hunk.start };
    const gap = base.slice(between.start, between.end);
    if (
      last !== undefined &&
      (SPACES.test(gap) || (GAP.test(gap) && isSwap(base, now, last, hunk))) &&
      !others.some((each) => touch(each, between))
    ) {
      joined[joined.length - 1] = { ...last, end: hunk.end, nowEnd: hunk.nowEnd };
    } else {
      joined.push(hunk);
    }
  }
  return joined;
}

/** Whether text that came is paragraphs of its own, beside a block and not in it. */
export const isApart = (text: string) => text.startsWith('\n\n') || text.endsWith('\n\n');

/** Whether a change puts paragraphs of their own beside words that a tool changed. */
const isBeside = ({ start, end }: BlockPlace, tool: readonly BlockPlace[]) =>
  start === end &&
  tool.every((each) => each.start < each.end && (start <= each.start || each.end <= start));

/**
 * The changes from a base to two other texts, `now` the file and Write's text, those that touch
 * together. New paragraphs beside a tool's words touch none of them.
 */
export function clustersOf(
  now: string,
  own: readonly WordHunk[],
  tool: readonly WordHunk[],
): Cluster[] {
  const alone = own.filter(
    (hunk) => isApart(now.slice(hunk.nowStart, hunk.nowEnd)) && isBeside(hunk, tool),
  );
  const rest = own.filter((hunk) => !alone.includes(hunk));
  const all = [
    ...rest.map((hunk) => ({ start: hunk.start, end: hunk.end, own: [hunk], tool: [] })),
    ...tool.map((hunk) => ({ start: hunk.start, end: hunk.end, own: [], tool: [hunk] })),
  ].toSorted((one, other) => one.start - other.start || one.end - other.end);
  const clusters: Cluster[] = [];
  for (const next of all) {
    const last = clusters.at(-1);
    if (last === undefined || !touch(last, next)) {
      clusters.push(next);
      continue;
    }
    last.end = Math.max(last.end, next.end);
    last.own.push(...next.own);
    last.tool.push(...next.tool);
  }
  return [
    ...clusters,
    ...alone.map((hunk) => ({ start: hunk.start, end: hunk.end, own: [hunk], tool: [] })),
  ];
}

/**
 * Where a stretch of the base is in the text that `hunks` lead to. No change crosses an edge of the
 * stretch, and `inside` are the changes in it.
 */
export function placeIn(
  { start, end }: BlockPlace,
  hunks: readonly WordHunk[],
  inside: readonly WordHunk[],
): BlockPlace {
  const before = hunks.filter((hunk) => !inside.includes(hunk) && hunk.end <= start).at(-1);
  const from = start + (before === undefined ? 0 : before.nowEnd - before.end);
  const last = inside.at(-1);
  return {
    start: from,
    end: last === undefined ? from + end - start : last.nowEnd + end - last.end,
  };
}

/** The words of some texts, in order, without what stands between them, for each text with any. */
export const wordLists = (texts: readonly string[]): string[][] =>
  texts.map((text) => wordRuns(text, '').was).filter(({ length }) => length > 0);

/** Each two words of a text that stand side by side. */
const wordPairs = (words: readonly string[]) =>
  words.slice(1).map((word, at) => `${words[at]!} ${word}`);

/** Whether two texts share two words that stand side by side. */
export function sharePairs(some: readonly string[][], others: readonly string[][]): boolean {
  const pairs = new Set(some.flatMap(wordPairs));
  return others.some((words) => wordPairs(words).some((pair) => pairs.has(pair)));
}

/** The words that some texts hold once in all. */
export function soleWords(texts: readonly string[]): Set<string> {
  const [once, more] = [new Set<string>(), new Set<string>()];
  for (const word of wordLists(texts).flat()) {
    (once.has(word) ? more : once).add(word);
  }
  return new Set([...once].filter((word) => !more.has(word)));
}

/** Whether a text of one word is a word of the other. */
const holdsOne = (some: readonly string[][], others: readonly string[][]) =>
  some.some(
    ([word, ...more]) => more.length === 0 && others.some((words) => words.includes(word!)),
  );

/**
 * Whether words that went from one place may be those that came at another: the two share two words
 * side by side, or a word that stands nowhere else, or one is a word of the other.
 *
 * @param sole - The words that Write's texts hold once, or the base's do.
 */
export const mayBeMoved = (
  went: readonly string[][],
  came: readonly string[][],
  sole: ReadonlySet<string>,
): boolean =>
  sharePairs(went, came) ||
  holdsOne(went, came) ||
  holdsOne(came, went) ||
  went.flat().some((word) => sole.has(word) && came.some((words) => words.includes(word)));
