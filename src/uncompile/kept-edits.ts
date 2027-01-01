/** A person's edits of a compiled file, on the file as a changed setting then compiles it. */
import type { WordHunk } from '../compare/align.ts';
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { placeIn, textHunks } from '../compile/word-merge.ts';
import type { Cluster } from '../compile/word-merge.ts';

/** Whether two changes are of the same words, or put words in at the same place. */
const meet = (one: Pick<Cluster, 'start' | 'end'>, other: WordHunk) =>
  (one.start < other.end && other.start < one.end) ||
  (one.start === one.end && other.start === other.end && one.start === other.start);

/** Two sides' changes of one text in its order, those of the same words together. */
export function clustersIn(own: readonly WordHunk[], set: readonly WordHunk[]): Cluster[] {
  const all = [
    ...own.map((hunk) => ({ start: hunk.start, end: hunk.end, own: [hunk], tool: [] })),
    ...set.map((hunk) => ({ start: hunk.start, end: hunk.end, own: [], tool: [hunk] })),
  ].toSorted((one, other) => one.start - other.start || one.end - other.end);
  const clusters: Cluster[] = [];
  for (const next of all) {
    const last = clusters.at(-1);
    const [hunk] = [...next.own, ...next.tool];
    if (last === undefined || !meet(last, hunk!)) {
      clusters.push(next);
      continue;
    }
    last.end = Math.max(last.end, next.end);
    last.own.push(...next.own);
    last.tool.push(...next.tool);
  }
  return clusters;
}

/** A compiled file with a setting's changes and a person's edits. */
interface MergedFile {
  text: string;
  /** Where the person's edits of words that the setting takes out are, in the person's file. */
  lost: BlockPlace[];
}

/**
 * A compiled file as a changed setting writes it, with a person's own edits in it. Where both change
 * the same words, the person's stay. Where the setting takes those words out of the file, so does
 * the merge, since the project has no place for an edit of them.
 *
 * @param was - The file as the last commit's compile wrote it.
 * @param now - The file, with the person's edits.
 * @param then - The file as the compile writes it with the setting changed.
 * @returns The file with both, and the edits that it does not hold.
 */
export function withOwnEdits(was: string, now: string, then: string): MergedFile {
  const [own, set] = [textHunks(was, now), textHunks(was, then)];
  const lost: BlockPlace[] = [];
  let [text, at] = ['', 0];
  for (const cluster of clustersIn(own, set)) {
    const isGone =
      cluster.tool.length > 0 && cluster.tool.every(({ nowStart, nowEnd }) => nowStart === nowEnd);
    const mine = placeIn(cluster, own, cluster.own);
    const isOwn = cluster.own.length > 0 && !isGone;
    if (cluster.own.length > 0 && isGone) {
      lost.push(mine);
    }
    const { start, end } = isOwn ? mine : placeIn(cluster, set, cluster.tool);
    text += was.slice(at, cluster.start) + (isOwn ? now : then).slice(start, end);
    at = cluster.end;
  }
  return { text: text + was.slice(at), lost };
}
