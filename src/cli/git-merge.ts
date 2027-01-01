/** `git merge`: a branch merged into the current one with the .scriv merge drivers. */
import type { ArgsDef, CommandContext } from 'citty';
import { z } from 'zod';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { printJson } from '@magicians/command-line/json';
import { mergeRef, scrivProject } from '../git/merge-ref.ts';
import type { MergeOutcome } from '../git/merge-ref.ts';
import { INSTALL_DRIVER } from '../git/driver-program.ts';
import { argument, json } from './args.ts';
import { defineInputCommand } from './input-command.ts';
import { scrivTools } from './main.ts';
import { writing, writingInput } from './saving.ts';

const say = (lines: readonly string[]) => process.stdout.write(`${lines.join('\n')}\n`);
const warn = (lines: readonly string[]) => process.stderr.write(`${lines.join('\n')}\n`);

/** How to resolve each refusal. */
const refusals: Record<Extract<MergeOutcome, { outcome: 'refused' }>['why'], string> = {
  'not a repository': 'The current folder is not in a git repository.',
  'unknown ref': 'No commit has that name. Check the name, or run git fetch first.',
  'detached HEAD': 'HEAD is detached. First, switch to the branch that gets the merge.',
  'same branch': 'That is the current branch. Switch to the branch that gets the merge.',
  'merge in progress': 'A merge is already in progress. Finish it, then run git commit.',
  'uncommitted changes': 'The working tree has changes that are not committed. Commit them first:',
  'drivers not set':
    'The .scriv merge drivers are not set in the git config of this clone. Without them, git merges .scriv projects line by line. Run scriv-tools git setup, then merge again. scriv-tools git status shows what is absent.',
  'driver fails':
    'A .scriv merge driver does not run. Without it, git leaves each .scrivx, docs.checksum, styles.xml and page file that both sides changed as a conflict, and does not say why. ' +
    `To fix it, ${INSTALL_DRIVER}. ` +
    'If a driver runs a different program, run scriv-tools git setup --replace. ' +
    'scriv-tools git status checks the drivers. The driver said:',
  'no merge rules':
    'The committed .gitattributes of this branch and of the ref do not have the .scriv merge rules. Without them, git merges .scriv projects line by line. Run scriv-tools git setup, commit .gitattributes, then merge again.',
};

/** What the merge did, as the person reads it. */
function mergeLines(merged: MergeOutcome): string[] {
  if (merged.outcome === 'refused') {
    return [`Not merged: ${refusals[merged.why]}`, ...(merged.detail ?? []).map((l) => `  ${l}`)];
  }
  const rules = merged.rulesFromRef
    ? [
        `The .gitattributes of this branch does not have the .scriv merge rules, so this merge used the rules of ${merged.ref}.`,
      ]
    : [];
  if (merged.outcome === 'up to date') {
    return [`Already up to date with ${merged.ref}.`];
  }
  if (merged.outcome === 'would merge') {
    return [
      `The merge of ${merged.ref} can start. These commits would come in:`,
      ...merged.came.map((commit) => `  ${commit}`),
      ...rules,
      'The command merged nothing, because --dry-run was given.',
    ];
  }
  if (merged.outcome === 'failed') {
    return [`git merge ${merged.ref} failed:`, merged.said, ...rules];
  }
  if (merged.outcome === 'not committed') {
    return [
      `${merged.ref} merged with no conflicts, but the merge commit failed: ${merged.said}`,
      'The merge stays in progress. Fix what failed, then run git commit to finish the merge. Or run git merge --abort to take the merge back.',
      ...rules,
    ];
  }
  if (merged.outcome === 'merged') {
    return [
      `Merged ${merged.ref} into this branch with no conflicts. The command did not push. These commits came in:`,
      ...merged.came.map((commit) => `  ${commit}`),
      ...(merged.stat === '' ? [] : [merged.stat]),
      ...rules,
    ];
  }
  const count = merged.scriv.length + merged.other.length + merged.driven.length;
  const lines = [
    `The merge stopped with ${count} conflicted ${count === 1 ? 'file' : 'files'}. The merge stays in progress for you to finish.`,
  ];
  if (merged.scriv.length > 0) {
    const projects = [...new Set(merged.scriv.map(scrivProject))].join(', ');
    lines.push(
      `Conflicts in .scriv pages, in ${projects}. To fix them, export the pages with scriv-tools, edit the export, and import it. Do not edit them by hand. Do not restore, check out or abort over .scriv content:`,
      ...merged.scriv.map((path) => `  ${path}`),
    );
  }
  if (merged.driven.length > 0) {
    lines.push(
      'The .scriv merge drivers merged these files. Where both sides changed the same thing, the drivers kept the value of this branch. What they said is below. ' +
        'To take the value of the other branch, make that change in the project with scriv-tools. An import of a page writes its docs.checksum line again. ' +
        'If nothing is below, a driver did not run. scriv-tools git status checks the drivers.',
      ...merged.driven.map((path) => `  ${path}`),
      ...(merged.said.length > 0
        ? ['What the merge wrote to stderr:', ...merged.said.map((line) => `  ${line}`)]
        : []),
    );
  }
  if (merged.other.length > 0) {
    lines.push('Other conflicts:', ...merged.other.map((p) => `  ${p}`));
  }
  lines.push('After you fix all files, run git add on each file. Then run git commit.', ...rules);
  return lines;
}

/** The arguments of `git merge`. */
const gitMergeArgs = {
  ref: argument('The branch or commit to merge in, such as origin/main.'),
  'dry-run': {
    type: 'boolean',
    description:
      'Merge nothing. Say what stops the merge, or print the commits that it would bring. It does not tell of conflicts.',
  },
  json: json(
    'Print the result as JSON: the outcome, the ref, and what the outcome has, such as the commits or the files in conflict.',
  ),
  quiet: { ...writing.quiet, description: 'Print nothing of a merge with no conflicts.' },
} satisfies ArgsDef;

/** The whole input of `git merge`. */
const gitMergeInput = z.object({ ref: z.string(), ...writingInput });

/** Runs `git merge` on its input, and gives back its exit code. */
async function runGitMerge(
  _context: CommandContext<typeof gitMergeArgs>,
  args: z.infer<typeof gitMergeInput>,
): Promise<ExitCode> {
  const merged = await mergeRef(process.cwd(), args.ref, scrivTools, args['dry-run']);
  const clean = !['refused', 'conflicted', 'failed', 'not committed'].includes(merged.outcome);
  if (args.json) {
    printJson(merged);
  } else if (!clean || !args.quiet) {
    (clean ? say : warn)(mergeLines(merged));
  }
  if (merged.outcome === 'conflicted') {
    return EXIT.conflict;
  }
  return clean ? EXIT.done : EXIT.failed;
}

export const merge = defineInputCommand({
  name: 'scriv-tools git merge',
  meta: {
    description:
      'Merge a ref into the current branch with the .scriv merge drivers. The command never rebases. ' +
      'If the .gitattributes of this branch does not have the .scriv rules, the command uses the rules of the ref. ' +
      'It refuses on the same branch, on a detached HEAD, during a merge, and with changes that are not committed. ' +
      'It also refuses when the drivers are not set or do not run. ' +
      'It makes the merge commit itself, with the message git gives it, so no git hook runs on that commit. ' +
      'Before it commits, it puts back in the list of styles of each project a style that one branch removed and a merged page uses. ' +
      'On a conflict, it prints the .scriv pages, the files that a driver merged and the other files, in different groups. ' +
      'Then it leaves the merge in progress, and fails with exit code 5. ' +
      'It never fetches, pushes or aborts.',
  },
  args: gitMergeArgs,
  input: gitMergeInput,
  run: runGitMerge,
});
