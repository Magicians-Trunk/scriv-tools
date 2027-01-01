/**
 * The project and a file, compared by what both were when the file last came in or went out. The record
 * holds hashes and no words, so the smallest place that the comparison tells apart is a block.
 */
import type { WordHunk } from '../compare/align.ts';
import { changedStretches } from '../compare/align.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { placeIn } from '../compile/word-merge.ts';
import { clustersIn } from '../uncompile/kept-edits.ts';
import type { PageVersion, RecordedParts } from './text-parts.ts';

/** A stretch of both versions of a page, with the side whose text the page takes. */
export interface SidesStep {
  /**
   * The side that changed there: the `file`, also where both have the same, or the `project`. Where
   * both changed, or nothing tells, a person says which text the page takes.
   */
  takes: 'project' | 'file' | 'asks';
  /** The parts of the project's version, from the first to one past the last. */
  project: BlockPlace;
  /** The parts of the file's version. */
  file: BlockPlace;
  /** Whether both versions have the same there. */
  isAlike: boolean;
  /** The parts that the record has there, by their hashes. Empty where both have what the record has. */
  was: readonly string[];
}

const ONE = 1;

/** A stretch part by part, where it has as many parts as before. */
function byPart({ start, end, nowStart, nowEnd }: WordHunk): WordHunk[] {
  if (end - start !== nowEnd - nowStart) {
    return [{ start, end, nowStart, nowEnd }];
  }
  return Array.from({ length: end - start }, (_, at) => ({
    start: start + at,
    end: start + at + ONE,
    nowStart: nowStart + at,
    nowEnd: nowStart + at + ONE,
  }));
}

/** The parts that changed. A stretch with as many parts as before changed part by part. */
const partHunks = (was: readonly string[], now: readonly string[]): WordHunk[] =>
  changedStretches([...was], [...now], () => ONE).flatMap(byPart);

const hashesOf = ({ parts }: Pick<PageVersion, 'parts'>) => parts.map(({ hash }) => hash);

/** The parts that two versions have alike, as pairs of their places, in order. */
function alikeIn(one: readonly string[], other: readonly string[]): [number, number][] {
  const pairs: [number, number][] = [];
  let [i, j] = [0, 0];
  const until = (end: number) => {
    for (; i < end; i += ONE, j += ONE) {
      pairs.push([i, j]);
    }
  };
  for (const { start, end, nowEnd } of changedStretches([...one], [...other], () => ONE)) {
    until(start);
    [i, j] = [end, nowEnd];
  }
  until(one.length);
  return pairs;
}

/**
 * The parts of the record, with those that both versions have and the record lacks, each at its place.
 * Such a part is no change of either side alone, as the text that a section layout writes around a page.
 * A part of the record that the project changed stands where the changed part does.
 */
function baseOf(
  was: readonly string[],
  ours: readonly string[],
  theirs: readonly string[],
): string[] {
  const shared = new Map(alikeIn(ours, theirs));
  const base: string[] = [];
  let [i, b] = [0, 0];
  for (const [end, held] of [...alikeIn(ours, was), [ours.length, was.length] as const]) {
    const run = Array.from({ length: end - i }, (_, at) => i + at);
    const left = was.slice(b, held);
    // Where both put the same part in the place of one of the record, that one is gone from both.
    const isReplaced = (part: string, at: number) =>
      left.length === run.length && shared.has(run[at]!) && ![...ours, ...theirs].includes(part);
    const gone = left.filter((part, at) => !isReplaced(part, at));
    // With no part of the project's own there, the file's own part says where they stood.
    const own =
      run.find((at) => !shared.has(at)) ??
      run.find((at) => shared.get(at)! > (shared.get(at - ONE) ?? -ONE) + ONE);
    for (const at of run) {
      if (at === own) {
        base.push(...gone.splice(0));
      }
      base.push(...(shared.has(at) ? [ours[at]!] : []));
    }
    base.push(...gone, ...was.slice(held, held + ONE));
    [i, b] = [end + ONE, held + ONE];
  }
  return base;
}

/** Whether both versions have the same parts at a place. */
const isSame = (
  project: readonly string[],
  file: readonly string[],
  places: Pick<SidesStep, 'project' | 'file'>,
) =>
  project.slice(places.project.start, places.project.end).join() ===
  file.slice(places.file.start, places.file.end).join();

/** How often a part stands in a version. */
const countOf = (parts: readonly string[], part: string) =>
  parts.filter((each) => each === part).length;

/** The parts of the record that a side put at another place. */
const movedBy = (base: readonly string[], now: readonly string[], hunks: readonly WordHunk[]) =>
  new Set(
    hunks
      .flatMap(({ nowStart, nowEnd }) => now.slice(nowStart, nowEnd))
      .filter((part) => base.includes(part)),
  );

/** The parts of both versions and of the record, by their hashes, with what each side changed. */
interface ComparedParts {
  base: readonly string[];
  now: Record<'project' | 'file', readonly string[]>;
  hunks: Record<'project' | 'file', readonly WordHunk[]>;
}

/** The stretches that changed, in order, each on its own. */
const changedSteps = ({ base, now, hunks }: ComparedParts): SidesStep[] =>
  clustersIn(hunks.file, hunks.project).map((cluster) => {
    const places = {
      project: placeIn(cluster, hunks.project, cluster.tool),
      file: placeIn(cluster, hunks.file, cluster.own),
    };
    const isBoth = cluster.own.length > 0 && cluster.tool.length > 0;
    const isAlike = isSame(now.project, now.file, places);
    const side = cluster.own.length === 0 ? 'project' : 'file';
    return {
      takes: isBoth && !isAlike ? 'asks' : side,
      ...places,
      isAlike,
      was: base.slice(cluster.start, cluster.end),
    };
  });

/**
 * The stretches, where one that brings a moved part asks too if the other side took the part out or moved
 * it as well, or if the place that it left is a question. The part would then come back, or stand there
 * twice.
 */
function withMoves(steps: readonly SidesStep[], { base, now, hunks }: ComparedParts) {
  const moved = {
    project: movedBy(base, now.project, hunks.project),
    file: movedBy(base, now.file, hunks.file),
  };
  const asked = new Set(steps.filter(({ takes }) => takes === 'asks').flatMap(({ was }) => was));
  return steps.map((step) => {
    if (step.takes === 'asks' || step.isAlike) {
      return step;
    }
    const { start, end } = step[step.takes];
    const other = step.takes === 'project' ? 'file' : 'project';
    const isAsked = now[step.takes]
      .slice(start, end)
      .filter((part) => base.includes(part))
      .some(
        (part) =>
          asked.has(part) ||
          moved[other].has(part) ||
          countOf(now[other], part) < countOf(base, part),
      );
    return isAsked ? { ...step, takes: 'asks' as const } : step;
  });
}

/**
 * The stretches of a page, in order, each with the side that changed.
 *
 * @param project - The page as the project compiles it.
 * @param file - The page with the changes of the file in it.
 * @param was - The page as the record has it. With none, nothing tells which side changed.
 */
export function comparedSides(
  project: Pick<PageVersion, 'parts'>,
  file: Pick<PageVersion, 'parts'>,
  was: Pick<RecordedParts, 'parts'> | undefined,
): SidesStep[] {
  const now = { project: hashesOf(project), file: hashesOf(file) };
  const base = was === undefined ? now.project : baseOf(was.parts, now.project, now.file);
  const parts = {
    base,
    now,
    hunks: { project: partHunks(base, now.project), file: partHunks(base, now.file) },
  };
  const changed = withMoves(changedSteps(parts), parts);
  const steps: SidesStep[] = [];
  let [i, j] = [0, 0];
  const alike = (count: number) => {
    for (let at = 0; at < count; at += 1) {
      steps.push({
        takes: 'file',
        project: { start: i + at, end: i + at + ONE },
        file: { start: j + at, end: j + at + ONE },
        isAlike: true,
        was: [],
      });
    }
  };
  for (const step of changed) {
    alike(step.project.start - i);
    steps.push(was === undefined && !step.isAlike ? { ...step, takes: 'asks' } : step);
    [i, j] = [step.project.end, step.file.end];
  }
  alike(now.project.length - i);
  return steps;
}
