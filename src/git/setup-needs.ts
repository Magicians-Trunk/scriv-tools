/**
 * What `setUpGit` would write in a repository, and whether the scriv-tools that its drivers run is
 * there, for a tool that asks a person first.
 */
import { delimiter, join } from 'node:path';
import { linkInput } from '@magicians/command-line/link';
import type { Repository } from '@magicians/git-repository';
import type { SetupTool } from './ignore-rules.ts';
import { runDriver } from './git-cli.ts';
import { complete, differing, linkedFiles, missing, mergeSetupOf } from './merge-rules.ts';
import type { MergeSetup } from './merge-rules.ts';
import { filesOf, ruleReplacements } from './rule-replacements.ts';
import type { RuleReplacement } from './rule-replacements.ts';
import { driverProgram } from './driver-program.ts';
import { HOOK_CHECK } from './styles-hook.ts';

/** A file that setup adds lines to. */
export interface SetupFile {
  /** Its path from the top of the repository. */
  path: string;
  /** Whether the file is there already, so that setup changes a file of the person's. */
  isThere: boolean;
}

/** A value that the repository has in the place of one that setup writes. */
export interface SetupDifference {
  /** The key of the git config, or the file and the number of the line. */
  where: string;
  /** The value or the line that is there. */
  was: string;
  /**
   * What `replace` writes: in its place, or for a line of another pattern, after it. None where only
   * the person can change it, such as a line of `.git/info/attributes`.
   */
  now?: string;
}

/** What a repository lacks of the setup. */
export interface GitSetupNeeds {
  /** The files that setup adds lines to. */
  files: SetupFile[];
  /** The keys that setup sets in the git config of the clone. */
  keys: string[];
  /** What has another value than setup writes. Setup changes it only with `replace`. */
  differs: SetupDifference[];
  /** The files that `replace` changes, by their paths from the top of the repository. */
  replaces: string[];
  /** The files to write or change that are links. Git follows none, so setup refuses to write them. */
  links: string[];
  /** Whether the repository has each rule and key as setup writes it. */
  isSetUp: boolean;
}

/** Whether a file is at a path from the top of a repository. */
const isThere = ({ fs, top }: Repository, path: string): Promise<boolean> =>
  fs.promises.lstat(join(top, path)).then(
    () => true,
    () => false,
  );

/** The lines that differ and that `replace` leaves as they are, each once. */
function keptLines(
  { rules, ignores }: MergeSetup,
  replacements: readonly RuleReplacement[],
): SetupDifference[] {
  const replaced = new Set(replacements.flatMap((each) => each.rules));
  const kept = new Map<string, string>();
  for (const rule of rules) {
    if (rule.state === 'different' && !replaced.has(rule.wanted)) {
      kept.set(`${rule.line.file}:${rule.line.number}`, rule.line.text);
    }
  }
  for (const rule of ignores) {
    if (rule.state === 'different') {
      const [file, number, ...text] = rule.found.split(':');
      kept.set(`${file}:${number}`, text.join(':'));
    }
  }
  return [...kept].map(([where, was]) => ({ where, was }));
}

/**
 * Reads what {@link setUpGit} would write in a repository. It writes nothing.
 *
 * @param repository - The repository, which can be one that a folder is yet to get.
 * @param tool - The tool that sets it up, with the lines that it needs.
 * @param project - The one project whose paths decide, by the path of its `.scriv` from the top. Each
 *   that git tracks by default.
 * @throws ProjectIsTopError When the top of the repository is a `.scriv`.
 */
export async function gitSetupNeeds(
  repository: Repository,
  tool: SetupTool,
  project?: string,
): Promise<GitSetupNeeds> {
  const setup = await mergeSetupOf(repository, tool, { project });
  const lacking = [
    ...(missing(setup.rules).length > 0 ? ['.gitattributes'] : []),
    ...(missing(setup.ignores).length > 0 ? ['.gitignore'] : []),
  ];
  const files: SetupFile[] = [];
  for (const path of lacking) {
    files.push({ path, isThere: await isThere(repository, path) });
  }
  const lines = ruleReplacements(setup);
  return {
    files,
    keys: missing(setup.keys).map(({ key }) => key),
    differs: [
      ...lines.map(({ line, text }) => ({
        where: `${line.file}:${line.number}`,
        was: line.text,
        now: text,
      })),
      ...differing(setup).map(({ wanted, found }) => ({
        where: wanted.key,
        was: found,
        now: wanted.value,
      })),
      ...keptLines(setup, lines),
    ],
    replaces: filesOf(lines),
    links: await linkedFiles(setup, true),
    isSetUp: complete(setup),
  };
}

/**
 * What stops the drivers and the hooks from a run of scriv-tools: it does not run, with what the
 * shell said, or only the folder that `scriv-tools link` links into has it. A person's shell has that
 * folder on its PATH, and an app that the shell did not start has not.
 */
export type DriverProblem =
  | {
      /** The shell could not run scriv-tools. */
      kind: 'fails';
      /** What the shell said. */
      reason: string;
    }
  | {
      /** Only the folder that `scriv-tools link` links into has scriv-tools. */
      kind: 'onlyLinked';
      /** That folder. */
      folder: string;
    };

/**
 * What stops the drivers and the hooks from a run of scriv-tools, or none where nothing does. It runs
 * no git.
 *
 * @param top - The folder that they run in.
 * @param env - The environment that git runs them in.
 */
export async function driverMissing(
  top: string,
  env: Readonly<Record<string, string | undefined>>,
): Promise<DriverProblem | undefined> {
  const check = `${driverProgram} ${HOOK_CHECK}`;
  const ran = await runDriver(top, check, env);
  if (ran.ok) {
    return undefined;
  }
  const folder = linkInput.shape.dir.parse(undefined);
  const PATH = [env.PATH, folder].filter(Boolean).join(delimiter);
  const linked = await runDriver(top, check, { ...env, PATH });
  return linked.ok
    ? { kind: 'onlyLinked', folder }
    : { kind: 'fails', reason: (linked.err || linked.out).trim() };
}
