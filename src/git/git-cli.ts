/**
 * The one place scriv-tools runs the git CLI: the merge of `git merge-ref`, which runs the docs
 * projects' merge drivers, and what only that merge can tell, its conflicts and its stat. The
 * check of a driver runs the driver's own command line, as git runs it in a merge. Everything else
 * reads and writes git through isomorphic-git (see `@magicians/git-repository`), the merge's
 * commit too.
 */
import { resolve } from 'node:path';
import { gitEnvironment } from '@magicians/git-repository/environment';
import { runProgram } from '@magicians/git-repository/program';
import type { ProgramRun } from '@magicians/git-repository/program';

/**
 * Runs `git <args>` in `cwd`. What git says names each path as it is, never quoted with its bytes
 * escaped, as git does by default to a path that is not ASCII.
 */
const runGit = (cwd: string, args: readonly string[]): Promise<ProgramRun> =>
  runProgram('git', ['-c', 'core.quotePath=false', ...args], { cwd, env: gitEnvironment() });

/**
 * The entries of what git wrote with `-z`, each ended by a NUL: paths as they are, where without
 * `-z` git quotes and escapes any that is not plain ASCII.
 */
const outputEntries = (text: string): string[] => text.split('\0').filter((entry) => entry !== '');

/**
 * Merges `ref` into the current branch of `cwd`'s worktree, and stops before the merge commit,
 * which `git merge-ref` makes itself, so that no hook runs on it. A fast-forward still moves the
 * branch. With `attributesFrom`, git reads the merge rules from that commit's `.gitattributes`.
 */
export const gitMerge = (cwd: string, ref: string, attributesFrom?: string): Promise<ProgramRun> =>
  runGit(cwd, [
    ...(attributesFrom === undefined ? [] : [`--attr-source=${attributesFrom}`]),
    'merge',
    '--no-commit',
    ref,
  ]);

/** The files a merge left in conflict in `cwd`'s worktree. */
export const conflictedFiles = async (cwd: string): Promise<string[]> =>
  outputEntries((await runGit(cwd, ['diff', '--name-only', '-z', '--diff-filter=U'])).out);

/** What a merge changed since `before`, as `git diff --shortstat` says it. */
export const mergeStat = async (cwd: string, before: string): Promise<string> =>
  (await runGit(cwd, ['diff', '--shortstat', before, 'HEAD'])).out.trim();

/**
 * Stages `file` of `cwd`'s worktree into the index that git names. A hook gets that index in
 * `GIT_INDEX_FILE`, such as the one that `git commit -a` commits, which is not the repository's own.
 * The variable names it from the folder the hook runs in.
 */
export function stageFile(cwd: string, file: string): Promise<ProgramRun> {
  const index = process.env.GIT_INDEX_FILE;
  const env = { ...gitEnvironment(), ...(index ? { GIT_INDEX_FILE: resolve(index) } : {}) };
  return runProgram('git', ['-c', 'core.quotePath=false', 'add', '--', file], { cwd, env });
}

/** The version of the git on PATH, as `git --version` says it. */
export const gitVersion = (cwd: string): Promise<ProgramRun> => runGit(cwd, ['--version']);

/** Runs a merge driver's command line in `cwd`, as git runs it, with git's environment or `env`. */
export const runDriver = (
  cwd: string,
  command: string,
  env: NodeJS.ProcessEnv = gitEnvironment(),
): Promise<ProgramRun> => runProgram('/bin/sh', ['-c', command], { cwd, env });
