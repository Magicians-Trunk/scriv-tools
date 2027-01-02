/**
 * The runs of paragraphs that both sides of a merge changed, each between two paragraphs that no side
 * changed, with the words of each version there.
 */
import { isRewritten, linesOf } from '../edit/split-paragraphs.ts';
import { CHANGED, soleMatches } from './break-words.ts';
import type { Side, Token, Version } from './break-words.ts';
import type { Sides } from './page-merge.ts';

/** A run of paragraphs of the base: the first, and the one past the last. */
export interface Run {
  from: number;
  to: number;
}

/** The paragraphs of a version, read. */
type Read = Pick<Version, 'faces'>;

/** What a side did to the paragraphs of the base. */
export interface Changes {
  /** The place in the side of each paragraph of the base that reads the same. */
  same: ReadonlyMap<number, number>;
  /** The paragraphs that it changed, took away, or put new ones beside. */
  changed: ReadonlySet<number>;
  /** The paragraphs that it put new ones before. */
  added: ReadonlySet<number>;
  /** The paragraphs of the side that are none of the base. */
  put: ReadonlySet<number>;
  /** The paragraphs that it wrote anew. */
  rewritten: ReadonlySet<number>;
}

function changesIn(base: Read, side: Read, beside: Read): Changes {
  const same = new Map<number, number>();
  const changed = new Set<number>();
  const added = new Set<number>();
  const put = new Set<number>();
  const rewritten = new Set<number>();
  let next = 0;
  for (const line of linesOf(base.faces, side.faces, beside.faces)) {
    if (line.kind === 'added') {
      added.add(next);
      put.add(line.now.paragraph);
      changed.add(next - 1).add(next);
      continue;
    }
    if (line.kind === 'same') {
      same.set(next, line.now.paragraph);
    } else {
      changed.add(next);
    }
    if (isRewritten(line)) {
      rewritten.add(next);
    }
    next += 1;
  }
  return { same, changed, added, put, rewritten };
}

/** A run of paragraphs that a side changed, in every version, between two that read the same in all. */
export interface Region {
  tokens: Sides<readonly Token[]>;
  /** The word of each side for each word of the base, where there is one that it can be. */
  at: Record<Side, (Token | undefined)[]>;
  /** The paragraphs of the base. */
  run: Run;
  /** The paragraphs of each version. */
  runs: Sides<Run>;
}

/** The paragraphs of a run. */
export const placesIn = ({ from, to }: Run) =>
  Array.from({ length: to - from }, (_, at) => from + at);

/**
 * The paragraphs between each two that read the same in every version, in order, with those before the
 * first and after the last. A run is empty where the two stand side by side.
 */
export function runsBetween(
  { base, ours, theirs }: Sides<Read>,
  changes: Record<Side, Changes>,
): Sides<Run>[] {
  const runs: Sides<Run>[] = [];
  let start = { base: 0, ours: 0, theirs: 0 };
  const { length } = base.faces;
  for (let to = 0; to <= length; to += 1) {
    const isEnd = to === length;
    const mine = isEnd ? ours.faces.length : changes.ours.same.get(to);
    const other = isEnd ? theirs.faces.length : changes.theirs.same.get(to);
    if (mine === undefined || other === undefined) {
      continue;
    }
    runs.push({
      base: { from: start.base, to },
      ours: { from: start.ours, to: mine },
      theirs: { from: start.theirs, to: other },
    });
    start = { base: to + 1, ours: mine + 1, theirs: other + 1 };
  }
  return runs;
}

/** Whether both sides changed the paragraphs of a run. */
export const isByBoth = (run: Run, changes: Record<Side, Changes>) =>
  CHANGED.every((side) => placesIn(run).some((at) => changes[side].changed.has(at)));

/** The runs of paragraphs that both sides changed, with their words. */
export function regionsIn(
  versions: Sides<Version>,
  tokens: Sides<readonly Token[]>,
  changes: Record<Side, Changes>,
): Region[] {
  const words = {
    base: Map.groupBy(tokens.base, ({ paragraph }) => paragraph),
    ours: Map.groupBy(tokens.ours, ({ paragraph }) => paragraph),
    theirs: Map.groupBy(tokens.theirs, ({ paragraph }) => paragraph),
  };
  const wordsIn = (side: keyof Sides<Version>, run: Run) =>
    placesIn(run).flatMap((paragraph) => words[side].get(paragraph) ?? []);
  return runsBetween(versions, changes)
    .filter((runs) => isByBoth(runs.base, changes))
    .map((runs) => {
      const base = wordsIn('base', runs.base);
      const ours = wordsIn('ours', runs.ours);
      const theirs = wordsIn('theirs', runs.theirs);
      const at = { ours: soleMatches(base, ours), theirs: soleMatches(base, theirs) };
      return { tokens: { base, ours, theirs }, at, run: runs.base, runs };
    });
}

/** What each side did to the paragraphs of the base. */
export const changesOf = ({ base, ours, theirs }: Sides<Read>): Record<Side, Changes> => ({
  ours: changesIn(base, ours, theirs),
  theirs: changesIn(base, theirs, ours),
});
