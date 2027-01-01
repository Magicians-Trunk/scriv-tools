/**
 * The git hooks that complete the lists of styles of a merge: the keys of the git config that set
 * them, and the check that they can run.
 */
import type { Repository } from '@magicians/git-repository';
import { gitVersion, runDriver } from './git-cli.ts';
import { INSTALL_DRIVER } from './driver-program.ts';
import type { DriverKey } from './setup-rules.ts';

/** The oldest git that runs a hook from the git config. */
export const CONFIG_HOOKS_SINCE = [2, 54] as const;

/** A version of git, as `git --version` says it: its numbers. */
const GIT_VERSION = /^git version (?<major>\d+)\.(?<minor>\d+)/;

/** The hooks: the name, the event each one runs on, when that is, and what then becomes of the list. */
const STYLE_HOOKS = [
  {
    name: 'scriv-styles',
    event: 'pre-merge-commit',
    when: 'before it commits a merge',
    list: 'Git does not take the list into the merge commit, so the merge stops before it. Finish it with git commit.',
  },
  {
    name: 'scriv-styles-commit',
    event: 'pre-commit',
    when: 'before each commit, such as the one that finishes a merge after a conflict',
    list: 'The commit takes the list in.',
  },
] as const;

/** What the hook says, in one line, when the command fails. */
const CANNOT_RUN =
  'The scriv-styles hook could not run scriv-tools git complete-styles, so the merge goes on with no check of its lists of styles.';

/** How to fix a hook whose scriv-tools is not on PATH, or lacks the command. */
const FIX_IT = `To fix it, ${INSTALL_DRIVER}.`;

/**
 * The exit codes of a shell that finds no such program or can't run it, and of a scriv-tools that has
 * no such command: a usage error.
 */
export const NOT_THERE = '126|127|2';

/**
 * The shell line of the hooks. It ends at once, with no word, where no merge is in progress, or
 * where the merge changes no `.scriv` file. It reads the commits that the merge joins from the
 * variables that git sets for `pre-merge-commit`, or from the record of the merge for `pre-commit`.
 * It fails only where `program` fails with exit code 6. Where `program` fails in another way, it
 * gives what `program` said, says so in one line, and lets the merge go on. Where `program` is not
 * there, or lacks the command, it says how to fix that instead of what the shell said.
 */
const hookLine = (program: string) =>
  [
    'h=$(git rev-parse --git-path MERGE_HEAD)',
    `c=$(cat "$h" 2>/dev/null; env | sed -n 's/^GITHEAD_\\([0-9a-f]*\\)=.*/\\1/p')`,
    't=',
    `for x in $c; do git diff --no-textconv --quiet HEAD "$x" -- '*.scriv/*' || t=1; done`,
    '[ -n "$t" ] || exit 0',
    `e=$(${program} git complete-styles 2>&1)`,
    's=$?',
    `case $s in 0|6) [ -z "$e" ] || printf '%s\\n' "$e" >&2; exit $s;; ${NOT_THERE}) echo '${CANNOT_RUN} ${FIX_IT}' >&2;; *) [ -z "$e" ] || printf '%s\\n' "$e" >&2; echo '${CANNOT_RUN}' >&2;; esac`,
  ].join('; ');

/** The arguments that check the command of the hooks: they ask for its help, so nothing changes. */
export const HOOK_CHECK = 'git complete-styles --help';

/** The git config keys that set the hooks, which run `program`. */
export const hookKeys = (program: string): DriverKey[] =>
  STYLE_HOOKS.flatMap(({ name, event, when, list }) => [
    {
      key: `hook.${name}.event`,
      value: event,
      what: `Has git run the ${name} hook ${when}. It runs beside any other hook. Git ${CONFIG_HOOKS_SINCE.join('.')} and newer run a hook from the git config.`,
    },
    {
      key: `hook.${name}.command`,
      value: hookLine(program),
      what: `Has git run ${program} git complete-styles, found on PATH, in a merge that changes a .scriv file. Git runs no merge driver for a Files/styles.xml that only one side changed. When such a list lacks a style that a merged page uses, the command puts the style back. ${list} Where the command cannot run, the hook says so, and the merge goes on.`,
    },
  ]);

/** Whether the hooks can run, and whether the git of the clone runs them. */
export type HookCheck =
  | { state: 'ready'; git: string; runsHooks: boolean }
  | { state: 'fails'; git: string; runsHooks: boolean; reason: string };

/** Whether the version that `git --version` gives runs a hook from the git config. */
export function runsConfigHooks(version: string): boolean {
  const found = GIT_VERSION.exec(version)?.groups;
  if (found === undefined) {
    return false;
  }
  const [major, minor] = [Number(found.major), Number(found.minor)];
  const [since, sinceMinor] = CONFIG_HOOKS_SINCE;
  return major > since || (major === since && minor >= sinceMinor);
}

/**
 * Checks the hooks as git runs them: the command they run is on PATH and has `git
 * complete-styles`, and the git of the clone runs hooks from its config. The check asks the command
 * for its help, so it changes nothing in a merge in progress.
 *
 * @param repository - The repository, whose worktree the check runs in.
 * @param program - The command the hooks run.
 * @param env - The environment that git runs them in: its own by default.
 */
export async function checkHooks(
  repository: Pick<Repository, 'top'>,
  program: string,
  env?: NodeJS.ProcessEnv,
): Promise<HookCheck> {
  const git = (await gitVersion(repository.top)).out.trim();
  const runsHooks = runsConfigHooks(git);
  const ran = await runDriver(repository.top, `${program} ${HOOK_CHECK}`, env);
  return ran.ok
    ? { state: 'ready', git, runsHooks }
    : { state: 'fails', git, runsHooks, reason: (ran.err || ran.out).trim() };
}
