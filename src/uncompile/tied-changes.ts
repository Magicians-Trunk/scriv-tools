/**
 * The changes that go into the project, or stay out of it, only together, for a person who leaves some
 * out: those that share lines of a file, those that one picked fix decides, and the halves of a move.
 */
import { mayShareMove, movingPhrases } from '../compile/change-moves.ts';
import type { ChangedFile, ShownChange } from './changed-files.ts';
import type { WholeFileChange } from './file-ties.ts';

/** A change that can't come in without another, or stay out without it. */
export interface TiedChange {
  /** The key of the change, as `ShownChange` has it. */
  key: string;
  /** What ties it to the other, in words. */
  why: string;
}

const MOVED_WORDS =
  'Words of these changes may have moved from one to the other, so they come in or stay out together.';

const ONE_FIX = 'One fix decides these changes, so they come in or stay out together.';

const WITH_FILE = 'The changes of a file that moved come in only with its move.';

/** The changes of some files that can come in, and what files do as a whole. */
export const comingIn = (files: readonly ChangedFile[]): (ShownChange | WholeFileChange)[] =>
  files.flatMap(({ changes, whole }) => [
    ...changes.filter(({ maps }) => maps !== 'none'),
    ...(whole?.comesIn ? [whole] : []),
  ]);

/** The groups of changes that a file's lines, its fixes and its move hold together. */
function groupsIn(files: readonly ChangedFile[]) {
  const shared = files.flatMap(({ together }) => together);
  const fixed = files
    .flatMap(({ choices }) => choices)
    .filter(({ answer }) => answer !== undefined)
    .map(({ keys }) => ({ keys, why: ONE_FIX }));
  return [...shared, ...fixed];
}

/**
 * The other changes that stay out where some stay out, or that come in where those come in.
 *
 * @param files - The files of a look.
 * @param of - The keys of the changes, and of what files do as a whole.
 * @param isOut - Whether they stay out.
 * @returns Each other change that can come in, with why it goes with one of those.
 * @example
 * ```ts
 * for (const { key, why } of tiedWith(files, [change.key], true)) {
 *   leave.add(key);
 * }
 * ```
 */
export function tiedWith(
  files: readonly ChangedFile[],
  of: readonly string[],
  isOut: boolean,
): TiedChange[] {
  const moving = comingIn(files).map((each) => ({ key: each.key, ...movingPhrases(each) }));
  const canCome = new Set(moving.map((each) => each.key));
  const groups = groupsIn(files);
  const tied = new Map(of.map((key) => [key, '']));
  const take = (keys: readonly string[], why: string) => {
    for (const each of keys) {
      if (canCome.has(each) && !tied.has(each)) {
        tied.set(each, why);
      }
    }
  };
  // The loop takes in each change that it adds, so those that go with that one follow.
  for (const at of tied.keys()) {
    for (const { keys, why } of groups) {
      if (keys.includes(at)) {
        take(keys, why);
      }
    }
    const { from, changes, whole } =
      files.find(
        (file) => file.whole?.key === at || file.changes.some((each) => each.key === at),
      ) ?? {};
    if (from !== undefined && whole !== undefined) {
      if (isOut && whole.key === at) {
        take(
          changes!.map((each) => each.key),
          WITH_FILE,
        );
      } else if (!isOut) {
        take([whole.key], WITH_FILE);
      }
    }
    const own = moving.find((each) => each.key === at);
    if (own !== undefined) {
      const others = moving.filter((each) => !tied.has(each.key) && mayShareMove(own, each));
      take(
        others.map((each) => each.key),
        MOVED_WORDS,
      );
    }
  }
  return [...tied].flatMap(([key, why]) => (why === '' ? [] : [{ key, why }]));
}
