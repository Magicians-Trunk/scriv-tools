/** `git complete-styles`: the styles that merged pages use, back in the lists of a merge in progress. */
import { resolveRef } from 'isomorphic-git';
import { z } from 'zod';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { at, openRepository } from '@magicians/git-repository';
import { conflictLine } from '../compare/compare-lines.ts';
import { commitsTakenIn, completeStyles as complete } from '../git/complete-styles.ts';
import type { CompletedList } from '../git/complete-styles.ts';
import { conflictedFiles } from '../git/git-cli.ts';
import { namedCommits } from '../git/page-driver.ts';
import { ProjectBusyError } from '../project/project-busy.ts';
import { defineInputCommand } from './input-command.ts';

const warn = (lines: readonly string[]) => process.stderr.write(`${lines.join('\n')}\n`);

/** Completes the lists of the merge in progress in the current folder, and gives back the exit code. */
async function runCompleteStyles(): Promise<ExitCode> {
  const here = process.cwd();
  const repository = await openRepository(here);
  if (repository === undefined) {
    warn(['The current folder is not in a git repository.']);
    return EXIT.failed;
  }
  const theirs = await commitsTakenIn(repository, process.env);
  if (theirs.length === 0) {
    return EXIT.done;
  }
  const ours = await resolveRef({ ...at(repository), ref: 'HEAD' });
  let lists: CompletedList[];
  try {
    lists = await complete({
      repository,
      commits: [ours, ...theirs],
      conflicted: new Set(await conflictedFiles(here)),
    });
  } catch (error) {
    if (error instanceof ProjectBusyError) {
      // Only this exit code has the hook stop the merge, whose list could lack a style.
      warn([error.message, 'The merge is not committed. To finish it after that, run git commit.']);
      return EXIT.difference;
    }
    throw error;
  }
  if (lists.length === 0) {
    return EXIT.done;
  }
  const written = lists.filter((list) => list.written);
  const conflicts = lists.flatMap(({ file, conflicts: found }) =>
    found.map((each) => `${file}: ${conflictLine(each)}.`),
  );
  // Before git writes the record of the merge, it names the commits for the hook, and takes nothing
  // that the hook stages into the merge commit.
  const isBeforeRecord = namedCommits(process.env).length > 0;
  warn([
    ...(written.length > 0
      ? [
          'One side of the merge removed styles that a merged page uses. The command put them back in these lists, and staged the lists:',
          ...written.map(({ file }) => `  ${file}`),
        ]
      : []),
    ...conflicts,
    ...(conflicts.length > 0
      ? [
          'The merge is not committed. Give each of those styles a name of its own first, then run git commit.',
        ]
      : isBeforeRecord
        ? ['The merge is not committed. To finish it, run git commit.']
        : []),
  ]);
  return conflicts.length > 0 || isBeforeRecord ? EXIT.difference : EXIT.done;
}

export const completeStyles = defineInputCommand({
  name: 'scriv-tools git complete-styles',
  meta: {
    description:
      'Put back in the Files/styles.xml of each project the styles that one side of a merge removed and a merged page uses, and stage the file. ' +
      'Git runs no merge driver for a list that only one side changed, so a plain git merge can leave such a list. ' +
      'scriv-tools git setup sets this command as a pre-merge-commit hook and a pre-commit hook. ' +
      'Git does not take what a pre-merge-commit hook stages into the merge commit. ' +
      'So when the command changes a list there, it fails with exit code 6, and git stops before the commit. To finish the merge, run git commit. ' +
      'In a commit, such as the one that finishes a merge, the commit takes the list in. ' +
      'Two styles that share a name in a merged list are a conflict, whether or not the command wrote the list. It fails with exit code 6 until each style has a name of its own. ' +
      'Where another program still writes one of the projects after 10 seconds, the command fails with exit code 6 too, so that git makes no commit with an unchecked list. ' +
      'When no merge is in progress, or no list lacks a style, the command writes nothing.',
  },
  args: {},
  input: z.object({}),
  run: runCompleteStyles,
});
