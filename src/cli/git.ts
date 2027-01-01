/** A git repository's setup for Scrivener projects, and the merge of a branch with it. */
import { defineCommand } from '@magicians/command-line/commands';
import type { ArgsDef } from 'citty';
import { z } from 'zod';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { printJson } from '@magicians/command-line/json';
import { askedYes, noInput, NoYesError } from '@magicians/command-line/questions';
import { driverProgram, INSTALL_DRIVER } from '../git/driver-program.ts';
import { quoted } from '../git/shell-quote.ts';
import { driversReport } from './git-checks.ts';
import { setupReport } from './git-report.ts';
import {
  complete,
  differing,
  missing,
  NotARepositoryError,
  plannedMergeSetup,
  readMergeSetup,
  rulesComment,
  setUpGit,
} from '../git/merge-rules.ts';
import { ruleReplacements } from '../git/rule-replacements.ts';
import type { MergeSetup, SetupWritten } from '../git/merge-rules.ts';
import type { DriverKey } from '../git/setup-rules.ts';
import { ignoreComment, SCRIV_TOOLS } from '../git/ignore-rules.ts';
import type { SetupTool } from '../git/ignore-rules.ts';
import { worktreeTop } from '@magicians/git-repository';
import { asksFirstInput } from './args.ts';
import { defineInputCommand } from './input-command.ts';
import { completeStyles } from './git-complete-styles.ts';
import { merge } from './git-merge.ts';
import { tell, writing, writingInput, wrote } from './saving.ts';

const say = (lines: readonly string[]) => process.stdout.write(`${lines.join('\n')}\n`);
const warn = (lines: readonly string[]) => process.stderr.write(`${lines.join('\n')}\n`);

/** The command that sets one key in this clone's own config. */
const setCommand = ({ key, value }: DriverKey) => `git config --local ${key} ${quoted(value)}`;

/**
 * Exactly what setup will write, and what each piece does. With `replace`, the keys it replaces.
 */
function planLines(setup: MergeSetup, replace: boolean): string[] {
  const rules = missing(setup.rules);
  const ignores = missing(setup.ignores);
  const keys = missing(setup.keys);
  const replaced = replace ? differing(setup) : [];
  const changes = replace ? ruleReplacements(setup) : [];
  const lines: string[] = [];
  for (const { line, kind, text } of changes) {
    lines.push(
      `Changes ${setup.top}/${line.file}, which you commit after:`,
      kind === 'change'
        ? `  line ${line.number}  was  ${line.text}`
        : `  after line ${line.number}, ${line.text}, adds a line that wins over it for .scriv files:`,
      kind === 'change' ? `           now  ${text}` : `  ${text}`,
    );
  }
  if (rules.length > 0) {
    lines.push(`Adds to ${setup.top}/.gitattributes, which you commit after:`, `  ${rulesComment}`);
    for (const rule of rules) {
      lines.push(`  ${rule.line}`, `      ${rule.what}`);
    }
  }
  if (ignores.length > 0) {
    lines.push(
      `Adds to ${setup.top}/.gitignore, which you commit after:`,
      `  ${ignoreComment(setup.tool)}`,
    );
    for (const rule of ignores) {
      lines.push(`  ${rule.line}`, `      ${rule.what}`);
    }
  }
  if (keys.length > 0) {
    lines.push(
      'Sets in the git config of this clone, which its worktrees share and git does not commit:',
    );
    for (const key of keys) {
      lines.push(`  ${setCommand(key)}`, `      ${key.what}`);
    }
  }
  if (replaced.length > 0) {
    lines.push('Replaces in the git config of this clone, which its worktrees share:');
    for (const { wanted, found } of replaced) {
      lines.push(`  ${wanted.key}`, `      was  ${found}`, `      now  ${wanted.value}`);
    }
  }
  return lines;
}

/** Why the command can't ask its question, or none where it can. */
function cannotAsk(args: Pick<GitSetupInput, 'no-input'>): string | undefined {
  if (args['no-input'] === true) {
    return '--no-input turns off the question';
  }
  return process.stdin.isTTY ? undefined : 'there is no terminal for the question';
}

/**
 * The setup of the repository the command runs in.
 *
 * @throws Error Outside a repository.
 */
async function setupHere(tool: SetupTool): Promise<MergeSetup> {
  const here = process.cwd();
  if ((await worktreeTop(here)) !== undefined) {
    return readMergeSetup(here, driverProgram, tool);
  }
  throw new Error(
    `${new NotARepositoryError(here).message} Run the command in the repository that you want to set up.`,
  );
}

/** The arguments of `git setup`. */
export const gitSetupArgs = {
  yes: {
    type: 'boolean',
    description: 'Write with no question. Use it in a script, or when an agent runs the command.',
  },
  replace: {
    type: 'boolean',
    description:
      'Also set each driver key that has a different value, such as a driver that runs a different scriv-tools, to the value of this scriv-tools. ' +
      'Also change each .gitattributes line that gives a .scriv file a different merge or diff, such as the merge=binary of an older scriv-tools. ' +
      'The command prints each old and new value and line first.',
  },
  ...writing,
  ...noInput,
} satisfies ArgsDef;

/** The whole input of `git setup`. */
export const gitSetupInput = z.object({
  ...asksFirstInput,
  replace: z.boolean().default(false),
  ...writingInput,
});

/** The input of `git setup`, as its schema parses it. */
type GitSetupInput = z.infer<typeof gitSetupInput>;

/**
 * Prints what setup wrote, or with `--dry-run` would write, and what is wrong after it, as
 * `--json` and `--dry-run` ask. With `--json`, it is one JSON object: the files, the keys set and
 * those that failed to set, and what is wrong as its warnings, which stderr then leaves out.
 */
function tellSetup(
  done: SetupWritten,
  problems: readonly string[],
  args: Pick<GitSetupInput, 'dry-run' | 'json'>,
): void {
  const files = [
    ...new Set(
      [...done.replaced, done.attributes, done.ignores].filter((file) => file !== undefined),
    ),
  ];
  const keys = done.keys.map(({ key }) => key);
  if (args.json) {
    const failed = done.failed.map(({ key, reason }) => ({ key: key.key, reason }));
    tell(wrote(files), args, { more: { keys, failed }, warnings: problems });
    return;
  }
  if (args['dry-run']) {
    tell(wrote(files), args);
  } else {
    for (const file of files) {
      say([`Wrote ${file}. Commit it.`]);
    }
    if (keys.length > 0) {
      say([`Set ${keys.join(', ')}.`]);
    }
  }
  if (problems.length > 0) {
    warn(problems);
  }
}

/**
 * What is wrong after setup: the keys it could not set, what still differs, and the drivers and hooks
 * that do not run. Its warnings are what no setup fixes, such as a git that runs no hook from its
 * config.
 */
async function problemsAfter(
  found: MergeSetup,
  done: SetupWritten,
  { dryRun, replace }: { dryRun: boolean; replace: boolean },
): Promise<{ problems: string[]; warnings: string[] }> {
  const warnings: string[] = [];
  const problems = done.failed.map(({ key, reason }) => `Could not set ${key.key}: ${reason}`);
  // A dry run writes nothing, so what it would replace still differs: only the rest stays.
  const after = dryRun ? found : await readMergeSetup(found.top, driverProgram, found.tool);
  const kept = dryRun && replace ? [] : after.keys;
  const planned = new Set(
    dryRun && replace ? ruleReplacements(found).flatMap(({ rules }) => rules) : [],
  );
  const rules = after.rules.filter(({ wanted }) => !planned.has(wanted));
  if ([...rules, ...after.ignores, ...kept].some(({ state }) => state === 'different')) {
    problems.push(
      'Some rules or keys have a different value. The command did not change them:',
      ...setupReport(after),
    );
  }
  // A dry run sets no driver key, so a check of the drivers would tell of keys it only plans.
  if (!dryRun) {
    const drivers = await driversReport(found.repository);
    if (!drivers.ready) {
      problems.push(...drivers.lines);
    }
    warnings.push(...(drivers.gitWarning === undefined ? [] : [drivers.gitWarning]));
  }
  return { problems, warnings };
}

/**
 * Runs `git setup` on its input, and gives back its exit code.
 *
 * @param args - The command's input.
 * @param tool - The tool whose command runs, with the `.gitignore` lines that it needs.
 */
export async function runGitSetup(args: GitSetupInput, tool: SetupTool): Promise<ExitCode> {
  const found = await setupHere(tool);
  const dryRun = args['dry-run'] === true;
  // With --json, stdout holds the JSON alone, so what a person reads goes to stderr.
  const show = args.json ? warn : say;
  const { replace } = args;
  const plan = planLines(found, replace);
  let done: SetupWritten = { replaced: [], keys: [], failed: [] };
  if (plan.length === 0) {
    show([
      complete(found)
        ? `Nothing to write: all rules and keys that ${tool.name} needs are already set.`
        : 'Nothing to write: no rule or key is absent. --replace changes a rule or driver key that has a different value.',
    ]);
  } else if (dryRun) {
    show(plan);
    done = plannedMergeSetup(found, replace);
  } else {
    const why = args.yes ? undefined : cannotAsk(args);
    // With --json, an error is the only text on stderr.
    if (why === undefined || !args.json) {
      show(plan);
    }
    if (why !== undefined) {
      throw new NoYesError(
        `Nothing was written, because ${why}. Run the command again with --yes to write these changes.`,
      );
    }
    if (!args.yes && !(await askedYes('Write these? [y/N] '))) {
      throw new NoYesError('Nothing was written.');
    }
    done = await setUpGit(found.top, { replace, tool: found.tool });
  }
  const { problems, warnings } = await problemsAfter(found, done, { dryRun, replace });
  tellSetup(done, [...problems, ...warnings], args);
  return problems.length > 0 ? EXIT.failed : EXIT.done;
}

/**
 * What the help of `git setup` says that it does.
 *
 * @param left - What the `.gitignore` lines keep out of commits, such as `scriv-tools leaves`.
 */
export const gitSetup = (left: string) =>
  'Set up the git repository in the current folder to merge and diff Scrivener projects with scriv-tools. ' +
  'It refuses a repository whose top is a .scriv folder, since the rules match no path in it. ' +
  'The command adds the .scriv merge and diff rules to .gitattributes. ' +
  `It adds to .gitignore what ${left}. ` +
  'It sets five merge drivers in the git config of this clone (git config --local). ' +
  'Four drivers run scriv-tools from PATH: for the .scrivx file, the docs.checksum file, the RTF of each page and the list of styles. One driver keeps the search index of this branch, which Scrivener makes again. ' +
  `To put scriv-tools on PATH, ${INSTALL_DRIVER}. ` +
  'Where scriv-tools does not run, git 2.42 and newer stop the merge before it changes a file. ' +
  'It sets a diff driver there too, so that git diff, git log -p and git show print a changed page or .scrivx file as text. ' +
  'It also sets a pre-merge-commit hook and a pre-commit hook there, beside any hook that the repository has. In a merge that changes a .scriv file, they run scriv-tools git complete-styles. Where that command cannot run, they say so, and the merge goes on. Git runs a hook from the git config from version 2.54. ' +
  'Then the command checks that each scriv-tools driver and the hooks run, and says when the git of the clone runs no hook from the git config. ' +
  'It prints what it will write, and asks first. ' +
  'If a rule or key has a different value, the command prints how to fix it, and does not change it. ' +
  'If you run the command again, it changes nothing.';

const setup = defineInputCommand({
  name: 'scriv-tools git setup',
  meta: {
    description: gitSetup(
      'scriv-tools leaves beside a .scriv folder that no commit needs: its temporary files',
    ),
  },
  args: gitSetupArgs,
  input: gitSetupInput,
  run: (_context, args) => runGitSetup(args, SCRIV_TOOLS),
});

/**
 * What to run when the repository is not set up: with --replace when a key or rule differs. Where
 * each is set, what does not run.
 */
const notSetUp = (found: MergeSetup) =>
  complete(found)
    ? 'Each rule and key is set, but a driver or the hooks do not run. The lines above say how to fix them.'
    : differing(found).length > 0 || ruleReplacements(found).length > 0
      ? `The repository is not set up. Run ${found.tool.name} git setup --replace to write what is absent and replace what differs.`
      : `The repository is not set up. Run ${found.tool.name} git setup to write what is absent.`;

/** The arguments of `git status`. */
export const gitStatusArgs = {
  json: {
    type: 'boolean',
    description:
      'Print the setup as JSON: the state of each rule and key, and the result of each driver. The field ready is true when all is set up.',
  },
} satisfies ArgsDef;

/** The whole input of `git status`. */
export const gitStatusInput = z.object({ json: z.boolean().optional() });

/**
 * Runs `git status` on its input, and gives back its exit code.
 *
 * @param args - The command's input.
 * @param tool - The tool whose command runs, with the `.gitignore` lines that it needs.
 */
export async function runGitStatus(
  args: z.infer<typeof gitStatusInput>,
  tool: SetupTool,
): Promise<ExitCode> {
  const found = await setupHere(tool);
  const drivers = await driversReport(found.repository);
  const ready = complete(found) && drivers.ready;
  if (args.json) {
    const { top, rules, ignores, keys } = found;
    printJson({ top, rules, ignores, keys, drivers: drivers.checks, hooks: drivers.hooks, ready });
  } else {
    say([...setupReport(found), ...drivers.lines]);
    if (drivers.gitWarning !== undefined) {
      warn([drivers.gitWarning]);
    }
  }
  if (!ready) {
    if (!args.json) {
      warn([notSetUp(found)]);
    }
    return EXIT.difference;
  }
  return EXIT.done;
}

/**
 * What the help of `git status` says that it does.
 *
 * @param who - Who needs the setup, such as `scriv-tools needs`.
 */
export const gitStatus = (who: string) =>
  `Print the setup that ${who} to merge and diff Scrivener projects, for the git repository in the current folder. ` +
  'For each .gitattributes rule, .gitignore rule and local driver key, the command prints ok, absent or differs. ' +
  'It also runs each scriv-tools driver as git runs it, checks that the hooks can run scriv-tools git complete-styles, and prints the results. It says when the git of the clone runs no hook from the git config. ' +
  'It writes nothing, and fails if a rule or key is absent or different, or a driver or the hooks do not run.';

const status = defineInputCommand({
  name: 'scriv-tools git status',
  meta: {
    description: gitStatus('scriv-tools needs'),
  },
  args: gitStatusArgs,
  input: gitStatusInput,
  run: (_context, args) => runGitStatus(args, SCRIV_TOOLS),
});

export const gitCommands = {
  git: defineCommand({
    meta: {
      description:
        'Set up a git repository to merge and diff Scrivener projects, print its setup, and merge a branch.',
    },
    subCommands: { setup, status, merge, 'complete-styles': completeStyles },
  }),
};
