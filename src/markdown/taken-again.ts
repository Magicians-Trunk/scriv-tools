/** What the files that items already hold give an ingest, and what its result says of them. */
import type { ChangeSet } from '../compile/change-set.ts';
import type { RawAgain } from './raw-again.ts';
import type { NewComments } from './new-file-comments.ts';
import { heldOtherwise, heldWhole, updatedIn } from './updated-in.ts';
import { emptyLineWords, withoutLines } from './held-empty-lines.ts';
import type { HeldEmptyLines } from './held-empty-lines.ts';
import type { HeldFiles } from './held-files.ts';
import type { Ingested } from './ingested.ts';

/** The changes of the files that items already hold, and what the uncompile makes of them. */
export interface TakenAgain {
  again: HeldFiles;
  /** The change set, where a file changed. */
  set?: ChangeSet;
  /** The comments that go into each new file. */
  comments: NewComments;
  /** Why changes stay out, in words. */
  left: string[];
  /** Each link or comment that went out, by the file or by the person's answer, in words. */
  linksOut: string[];
  /** Each link of the changes to a file of the folder that stays an address, in words, with why. */
  linksPlain: string[];
  /** Each comment that went with its words to another item, in words. */
  commentsMoved: string[];
  /** Each number of a list that the compile writes otherwise than its file, in words. */
  numbers: string[];
  /** The empty lines of each file, where the compile writes more or fewer, by its path from the folder. */
  emptyLines: ReadonlyMap<string, HeldEmptyLines>;
}

/** Why changes of the files that items already hold stay out. */
export const leftAgain = (taken: TakenAgain | undefined): string[] =>
  taken === undefined ? [] : [...taken.again.left, ...taken.left];

/** What the result of an intake says of the files that items already hold. */
export function saidAgain(
  taken: TakenAgain | undefined,
  root: string,
  { items = [], said = [] }: Partial<RawAgain> = {},
): Partial<Ingested> {
  if (taken === undefined) {
    return {};
  }
  const updated = updatedIn(taken.set, [...taken.again.fronts, ...items], root);
  return {
    standing: [...taken.again.standing, ...heldOtherwise(taken.again, taken.set, root), ...said],
    linksOut: taken.linksOut,
    commentsMoved: taken.commentsMoved,
    writtenOtherwise: [
      ...taken.again.writtenOtherwise,
      ...taken.numbers,
      ...[...taken.emptyLines].flatMap(([file, lines]) =>
        emptyLineWords(withoutLines(lines, taken.again.saidLines.get(file))).map(
          (words) => `${file}: ${words}`,
        ),
      ),
    ],
    emptyLines: taken.emptyLines,
    updated,
    heldWhole: heldWhole(taken.again, taken.set, updated, root),
  };
}
