/**
 * Takes another branch into the current one by merge, with the Scrivener merge drivers, so `.scriv`
 * projects merge by scriv-tools' model. It never rebases, pushes, aborts or sets git config, and
 * on a conflict leaves the merge in progress.
 */
import type { CommandDef } from 'citty';
import { currentBranch, expandRef, isDescendent, readCommit, resolveRef } from 'isomorphic-git';
import type { StatusRow } from 'isomorphic-git';
import { conflictedFiles, gitMerge, mergeStat } from './git-cli.ts';
import { commitMerge } from './merge-commit.ts';
import { checkDrivers } from './driver-check.ts';
import { conflictLine } from '../compare/compare-lines.ts';
import { commitsTakenIn, completeStyles } from './complete-styles.ts';
import { keyStandings } from './merge-rules.ts';
import { isProjectTop, ruleStandings } from './rule-standings.ts';
import { driverKeys, scrivMergeRules } from './setup-rules.ts';
import { at, openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import { readConfig } from '@magicians/git-repository/config';
import { commitOf } from '@magicians/git-repository/revision';
import { shortIds } from '@magicians/git-repository/short-id';
import { worktreeStatus } from '@magicians/git-repository/worktree-status';
import type { DriverCheck } from './driver-check.ts';

/** Why the merge did not start. */
type MergeRefusal =
  | 'not a repository'
  | 'unknown ref'
  | 'detached HEAD'
  | 'same branch'
  | 'merge in progress'
  | 'uncommitted changes'
  | 'drivers not set'
  | 'driver fails'
  | 'no merge rules';

/** What `mergeRef` did. */
export type MergeOutcome =
  | { outcome: 'refused'; why: MergeRefusal; detail?: string[] }
  | { outcome: 'up to date'; ref: string; rulesFromRef: boolean }
  /** What a dry run says of a merge that would start: the commits that it would bring. */
  | { outcome: 'would merge'; ref: string; rulesFromRef: boolean; came: string[] }
  | { outcome: 'merged'; ref: string; rulesFromRef: boolean; came: string[]; stat: string }
  | {
      outcome: 'conflicted';
      ref: string;
      rulesFromRef: boolean;
      /** The conflicted pages and other files inside a `.scriv` that no driver merges. */
      scriv: string[];
      /** The conflicted files outside any `.scriv`. */
      other: string[];
      /** The conflicted files a merge driver merges: each `.scrivx` and `docs.checksum`. */
      driven: string[];
      /** What git and the drivers it ran wrote to stderr. */
      said: string[];
    }
  | { outcome: 'failed'; ref: string; rulesFromRef: boolean; said: string }
  /** The merge had no conflicts, and its commit failed, so the merge is still in progress. */
  | { outcome: 'not committed'; ref: string; rulesFromRef: boolean; said: string };

/** The `.scriv` project a repository path is inside, or nothing. */
export function scrivProject(path: string): string | undefined {
  const parts = path.split('/');
  const found = parts.findIndex(
    (part, index) => part.endsWith('.scriv') && index < parts.length - 1,
  );
  return found === -1 ? undefined : parts.slice(0, found + 1).join('/');
}

/** Whether `source`'s committed `.gitattributes` gives the files of every project their merge rules. */
const hasRules = async (repository: Repository, source: string) =>
  !isProjectTop(repository) &&
  (await ruleStandings(repository, scrivMergeRules, { source })).every(
    ({ state }) => state === 'present',
  );

/** A refusal, with the lines it is about. */
const refuse = (why: MergeRefusal, ...detail: string[]): MergeOutcome => ({
  outcome: 'refused',
  why,
  ...(detail.length > 0 ? { detail } : {}),
});

/**
 * The status letter of a file in the index against HEAD, from isomorphic-git's numbers: gone from
 * the index, new in it, the same, or changed.
 */
const indexLetter = (head: number, stage: number) =>
  stage === 0 ? 'D' : head === 0 ? 'A' : stage === 1 ? ' ' : 'M';

/** The status letter of a file in the working tree against the index. */
function worktreeLetter(workdir: number, stage: number) {
  if (stage === 0) {
    return ' ';
  }
  if (workdir === 0) {
    return 'D';
  }
  return stage === 2 || (stage === 1 && workdir === 1) ? ' ' : 'M';
}

/** A file's line of `git status --porcelain`, or nothing when it is untracked or unchanged. */
function statusLine([path, head, workdir, stage]: StatusRow) {
  const untracked = head === 0 && stage === 0;
  const unchanged = head === 1 && workdir === 1 && stage === 1;
  if (untracked || unchanged) {
    return [];
  }
  return [`${indexLetter(head, stage)}${worktreeLetter(workdir, stage)} ${path}`];
}

/**
 * Each file whose index or working tree differs from HEAD, as `git status --porcelain
 * --untracked-files=no` lists it: its two status letters, then its path as it is.
 */
async function uncommitted(repository: Repository): Promise<string[]> {
  const rows = await worktreeStatus(repository);
  return rows.flatMap(statusLine);
}

/** The full name `ref` stands for, such as `refs/heads/main`, or none for a commit's id. */
async function fullName(repository: Repository, ref: string, branch: string) {
  if (ref === 'HEAD') {
    return branch;
  }
  return expandRef({ ...at(repository), ref }).catch(() => undefined);
}

/** Whether a merge is in progress: one that stopped for a conflict, or before its commit. */
const merging = (repository: Repository) =>
  resolveRef({ ...at(repository), ref: 'MERGE_HEAD' }).then(
    () => true,
    () => false,
  );

/** What is wrong with a merge driver, or nothing when it runs. */
function driverProblem(check: DriverCheck) {
  if (check.state === 'unknown') {
    return [`${check.command}: this scriv-tools does not have that command.`];
  }
  if (check.state === 'other') {
    return [`${check.command}: this is not the line that scriv-tools git setup writes.`];
  }
  if (check.state === 'unreadable') {
    return [`${check.command}: scriv-tools cannot read this line as a command and its arguments.`];
  }
  return check.state === 'fails' ? [`${check.command}: ${check.reason}`] : [];
}

/** Why the merge must not start here, or nothing when it may. */
async function refusal(
  repository: Repository,
  ref: string,
  commandLine: CommandDef,
): Promise<MergeOutcome | undefined> {
  const known = await commitOf(repository, ref).then(
    () => true,
    () => false,
  );
  if (!known) {
    return refuse('unknown ref');
  }
  const branch = await currentBranch({ ...at(repository), fullname: true });
  if (branch === undefined) {
    return refuse('detached HEAD');
  }
  if ((await fullName(repository, ref, branch)) === branch) {
    return refuse('same branch');
  }
  if (await merging(repository)) {
    return refuse('merge in progress');
  }
  const changed = await uncommitted(repository);
  if (changed.length > 0) {
    return refuse('uncommitted changes', ...changed);
  }
  // The person may mean a driver set differently. Whether it runs decides.
  const keys = await keyStandings(repository, driverKeys());
  if (keys.some(({ state }) => state === 'missing')) {
    return refuse('drivers not set');
  }
  const failing = (await checkDrivers(repository, commandLine)).flatMap(driverProblem);
  if (failing.length > 0) {
    return refuse('driver fails', ...failing);
  }
  return undefined;
}

/** A project's list of styles, by the end of its path. */
const STYLES_FILE = '.scriv/Files/styles.xml';

/** Whether a merge driver merges the file at `path`: a `.scrivx`, a `docs.checksum` or the styles. */
const driven = (path: string) =>
  path.endsWith('.scrivx') || path.endsWith('/docs.checksum') || path.endsWith(STYLES_FILE);

/**
 * Completes the lists of styles of a merge in progress in `cwd`.
 *
 * @returns The lists whose styles share a name now, and what the person needs to hear.
 */
async function completed(repository: Repository, ours: string, cwd: string) {
  const conflicted = new Set(await conflictedFiles(cwd));
  const commits = [ours, ...(await commitsTakenIn(repository, {}))];
  const lists = await completeStyles({ repository, commits, conflicted });
  const clashes = lists.filter(({ conflicts: held }) => held.length > 0);
  return {
    files: clashes.map(({ file }) => file),
    said: clashes.flatMap((list) =>
      list.conflicts.map((each) => `${list.file}: ${conflictLine(each)}`),
    ),
  };
}

/** What an error says. */
const messageOf = (error: unknown) => String(Reflect.get(Object(error), 'message'));

/** The conflicted files: those a driver merges, the rest in a `.scriv`, and the others. */
async function conflicts(
  cwd: string,
): Promise<{ scriv: string[]; other: string[]; driven: string[] }> {
  const conflicted = await conflictedFiles(cwd);
  const rest = conflicted.filter((path) => !driven(path));
  return {
    scriv: rest.filter((path) => scrivProject(path) !== undefined),
    other: rest.filter((path) => scrivProject(path) === undefined),
    driven: conflicted.filter(driven),
  };
}

/**
 * The commits the merge brought, newest first, as `git log --oneline --first-parent before..tip`
 * lists them: the first-parent line from `tip`, down to the first commit `before` has.
 */
async function came(repository: Repository, before: string, tip: string): Promise<string[]> {
  const shorten = await shortIds(repository, await readConfig(repository));
  const lines: string[] = [];
  for (let oid: string | undefined = tip; oid !== undefined;) {
    const had =
      oid === before ||
      (await isDescendent({ ...at(repository), oid: before, ancestor: oid, depth: -1 }));
    if (had) {
      break;
    }
    const { commit } = await readCommit({ ...at(repository), oid });
    const [subject = ''] = commit.message.split('\n');
    lines.push(`${await shorten(oid)} ${subject}`);
    oid = commit.parent[0];
  }
  return lines;
}

/**
 * Merges `ref` into the current branch of `cwd`'s worktree, and never rebases. Git reads merge
 * rules from the branch that the merge goes into, so when this branch's committed `.gitattributes`
 * lacks the `.scriv` rules and `ref`'s has them, the merge reads `ref`'s. It does not fetch.
 *
 * @param cwd - A folder in the worktree whose branch takes the merge.
 * @param ref - The branch or commit to merge in.
 * @param commandLine - The scriv-tools command line, whose commands each driver must name.
 * @param dryRun - Merges nothing, once the merge has nothing that stops its start.
 */
export async function mergeRef(
  cwd: string,
  ref: string,
  commandLine: CommandDef,
  dryRun = false,
): Promise<MergeOutcome> {
  const repository = await openRepository(cwd);
  if (repository === undefined) {
    return refuse('not a repository');
  }
  const refused = await refusal(repository, ref, commandLine);
  if (refused) {
    return refused;
  }
  const rulesFromRef = !(await hasRules(repository, 'HEAD'));
  if (rulesFromRef && !(await hasRules(repository, ref))) {
    return { outcome: 'refused', why: 'no merge rules' };
  }
  const head = () => resolveRef({ ...at(repository), ref: 'HEAD' });
  const before = await head();
  const about = { ref, rulesFromRef };
  if (dryRun) {
    const commits = await came(repository, before, await commitOf(repository, ref));
    return commits.length === 0
      ? { outcome: 'up to date', ...about }
      : { outcome: 'would merge', ...about, came: commits };
  }
  const merged = await gitMerge(cwd, ref, rulesFromRef ? ref : undefined);
  // A fast-forward leaves no merge to finish.
  const isMerging = await merging(repository);
  let problem: string | undefined;
  let clashes: { files: string[]; said: string[] } = { files: [], said: [] };
  try {
    clashes = isMerging ? await completed(repository, before, cwd) : clashes;
  } catch (error) {
    problem = messageOf(error);
  }
  if (!merged.ok || clashes.files.length > 0) {
    const found = await conflicts(cwd);
    const driverMerged = [...found.driven, ...clashes.files];
    if (found.scriv.length + found.other.length + driverMerged.length === 0) {
      return { outcome: 'failed', ...about, said: [merged.out, merged.err].join('\n').trim() };
    }
    const said = [
      ...(merged.err === '' ? [] : merged.err.split('\n')),
      ...clashes.said,
      ...(problem === undefined ? [] : [problem]),
    ];
    return { outcome: 'conflicted', ...about, ...found, driven: driverMerged, said };
  }
  if (isMerging) {
    problem ??= await commitMerge(repository).then(() => undefined, messageOf);
    if (problem !== undefined) {
      return { outcome: 'not committed', ...about, said: problem };
    }
  }
  if ((await head()) === before) {
    return { outcome: 'up to date', ...about };
  }
  return {
    outcome: 'merged',
    ...about,
    came: await came(repository, before, await commitOf(repository, ref)),
    stat: await mergeStat(cwd, before),
  };
}
