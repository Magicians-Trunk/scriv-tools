/** The settings of the step that pairs the moved and renamed files of a folder. */
import { z } from 'zod';

/** What the pairing compares the last commit with. */
export const COMPARED_WITH = {
  /** The index, so a move counts once git has it, as after `git mv` or `git add`. */
  index: 'index',
  /**
   * The files on the disk, so a move counts at once. A file that git does not track counts too,
   * unless git ignores it.
   */
  workingTree: 'working-tree',
} as const;

/** Git's own least likeness for a rename, in percent. */
export const LIKENESS = 50;

/** All the likeness that two files can have, in percent. */
export const FULL_LIKENESS = 100;

/**
 * Git's default rename limit: it compares no files by likeness when more pairs remain than the
 * limit's square.
 */
export const RENAME_LIMIT = 1000;

/** The settings of the pairing of moved files. */
export const movedFilesSettings = z.object({
  /** What the last commit is compared with. */
  compareWith: z
    .enum(COMPARED_WITH)
    .optional()
    .describe(
      `What the last commit is compared with to find the files that moved: the index, or the working tree, where a new file counts unless git ignores it. Of git's line-end settings, the working tree follows only core.autocrlf at true in the repository's own config. With core.autocrlf in your own git config, or eol in .gitattributes, a file with Windows line ends reads as other bytes than the last commit holds, so it can fail to pair. The default is ${COMPARED_WITH.index}.`,
    ),
  /** The least part of a file, in percent, that comes from the old one for the two to pair. */
  likeness: z
    .number()
    .int()
    .min(1)
    .max(FULL_LIKENESS)
    .optional()
    .describe(
      `How alike two files must be, in percent, to pair as one that moved. Two files of one name that no other file has pair before the others, where they are alike by the percentage halfway to 100. ${FULL_LIKENESS} pairs only files with the same bytes. The default is git's own, ${LIKENESS}.`,
    ),
  /** The rename limit, or 0 for none. */
  limit: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe(
      `The rename limit: when more pairs of files are left than its square, only files with the same bytes or the same name pair. 0 is no limit. The default is the repository's status.renameLimit, else its diff.renameLimit, else git's own, ${RENAME_LIMIT}.`,
    ),
});

/** The settings of the pairing of moved files. See `movedFilesSettings`. */
export type MovedFilesSettings = z.infer<typeof movedFilesSettings>;
