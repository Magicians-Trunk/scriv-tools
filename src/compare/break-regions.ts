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

/** What a side did to the paragraphs of the base. */
export interface Changes {
  /** The place in the side of each paragraph of the base that reads the same. */
  same: ReadonlyMap<number, number>;
  /** The paragraphs that it changed, took away, or put new ones beside. */
  changed: ReadonlySet<number>;
  /** The paragraphs that it put new ones before. */
  added: ReadonlySet<number>;
  /** The paragraphs that it took away. */
  gone: ReadonlySet<number>;
  /** The paragraphs that it wrote anew. */
  rewritten: ReadonlySet<number>;
}

export function changesIn(base: Version, side: Version, beside: Version): Changes {
  const same = new Map<number, number>();
  const changed = new Set<number>();
  const added = new Set<number>();
  const gone = new Set<number>();
  const rewritten = new Set<number>();
  let next = 0;
  for (const line of linesOf(base.faces, side.faces, beside.faces)) {
    if (line.kind === 'added') {
      added.add(next);
      changed.add(next - 1).add(next);
      continue;
    }
    if (line.kind === 'same') {
      same.set(next, line.now.paragraph);
    } else {
      changed.add(next);
    }
    if (line.kind === 'removed') {
      gone.add(next);
    }
    if (isRewritten(line)) {
      rewritten.add(next);
    }
    next += 1;
  }
  return { same, changed, added, gone, rewritten };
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

/** The runs of paragraphs that both sides changed, each between two paragraphs that no side changed. */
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
  const regions: Region[] = [];
  let start = { base: 0, ours: 0, theirs: 0 };
  const { length } = versions.base.faces;
  for (let to = 0; to <= length; to += 1) {
    const [mine, other] = CHANGED.map((side) =>
      to === length ? versions[side].faces.length : changes[side].same.get(to),
    );
    if (mine === undefined || other === undefined) {
      continue;
    }
    const run = { from: start.base, to };
    if (CHANGED.every((side) => placesIn(run).some((at) => changes[side].changed.has(at)))) {
      const base = wordsIn('base', run);
      const runs = {
        base: run,
        ours: { from: start.ours, to: mine },
        theirs: { from: start.theirs, to: other },
      };
      const ours = wordsIn('ours', runs.ours);
      const theirs = wordsIn('theirs', runs.theirs);
      const at = { ours: soleMatches(base, ours), theirs: soleMatches(base, theirs) };
      regions.push({ tokens: { base, ours, theirs }, at, run, runs });
    }
    start = { base: to + 1, ours: mine + 1, theirs: other + 1 };
  }
  return regions;
}
