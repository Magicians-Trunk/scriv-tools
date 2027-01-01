/**
 * What a repository has of the rules that git needs for Scrivener projects, what `git setup` would
 * write, and the write of it: the `.gitattributes` lines, the `.gitignore` lines, and the local git
 * config.
 */
import { join, resolve } from 'node:path';
import { setConfig } from 'isomorphic-git';
import { ignoreComment, SCRIV_TOOLS, scrivIgnoreRules } from './ignore-rules.ts';
import type { IgnoreRule, SetupTool } from './ignore-rules.ts';
import { at, openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import { readConfig } from '@magicians/git-repository/config';
import { isLink, RULE_FILES } from './rule-files.ts';
import { filesOf, replaceLines, ruleReplacements } from './rule-replacements.ts';
import { ignoreStandings, isProjectTop, ruleStandings } from './rule-standings.ts';
import type { RuleStanding, Standing } from './rule-standings.ts';
import { driverProgram } from './driver-program.ts';
import { diffKeys, driverKeys, scrivRules } from './setup-rules.ts';
import type { DriverKey } from './setup-rules.ts';

/** What a repository has of the attribute rules, driver keys and ignore rules. */
export interface MergeSetup {
  /** The repository, whose worktree's `.gitattributes` and `.gitignore` setup writes. */
  repository: Repository;
  /** The worktree's top level. */
  top: string;
  rules: RuleStanding[];
  keys: Standing<DriverKey>[];
  ignores: Standing<IgnoreRule>[];
  /** The tool that sets the repository up. */
  tool: SetupTool;
}

/** A folder that is in no git repository. */
export class NotARepositoryError extends Error {
  constructor(folder: string) {
    super(`${folder} is in no git repository.`);
    this.name = 'NotARepositoryError';
  }
}

/**
 * A repository whose top is a `.scriv`. The rules match the paths of a `.scriv` folder in the
 * repository, and there it has none. scriv-tools adds no file of its own to a `.scriv` either.
 */
export class ProjectIsTopError extends Error {
  constructor(top: string) {
    super(
      `${top} is a git repository itself, so git finds no .scriv folder in it to give the merge rules to. Make the repository in the folder that holds the .scriv.`,
    );
    this.name = 'ProjectIsTopError';
  }
}

/** A `.gitattributes` or `.gitignore` that is a link. */
export class LinkedRulesError extends Error {
  constructor(file: string) {
    super(
      `${file} is a link, which git does not follow, so rules in it do nothing. Put a file in its place.`,
    );
    this.name = 'LinkedRulesError';
  }
}

/** Where a repository stands on `key`, by the value git gives it, if any. */
function keyStanding(key: DriverKey, found: string | undefined): Standing<DriverKey> {
  if (found === undefined) {
    return { wanted: key, state: 'missing' };
  }
  if (found === key.value) {
    return { wanted: key, state: 'present' };
  }
  return { wanted: key, state: 'different', found };
}

/** Where a repository stands on each of `keys`. A key set in the person's own config counts, as it does for git. */
export async function keyStandings(
  repository: Repository,
  keys: readonly DriverKey[],
): Promise<Standing<DriverKey>[]> {
  const config = await readConfig(repository);
  return keys.map((key) => keyStanding(key, config.get(key.key)));
}

/** What the repository `cwd` is in has of the attribute rules, the drivers' keys and the ignore rules. */
export async function readMergeSetup(
  cwd: string,
  program: string = driverProgram,
  tool: SetupTool = SCRIV_TOOLS,
  project?: string,
): Promise<MergeSetup> {
  const repository = await openRepository(cwd);
  if (repository === undefined) {
    throw new NotARepositoryError(resolve(cwd));
  }
  return mergeSetupOf(repository, tool, { program, project });
}

/**
 * What a repository has of the attribute rules, the drivers' keys and the ignore rules.
 *
 * @param repository - The repository.
 * @param tool - The tool that sets it up.
 * @param options - The program that the drivers run, and the one project to ask for, by its path from
 *   the top: each that git tracks by default.
 * @throws ProjectIsTopError When the top of the repository is a `.scriv`.
 */
export async function mergeSetupOf(
  repository: Repository,
  tool: SetupTool,
  { program, project }: { program?: string; project?: string | undefined } = {},
): Promise<MergeSetup> {
  if (isProjectTop(repository)) {
    throw new ProjectIsTopError(repository.top);
  }
  return {
    repository,
    top: repository.top,
    rules: await ruleStandings(repository, scrivRules, { project }),
    keys: await keyStandings(repository, [...driverKeys(program), ...diffKeys(program)]),
    ignores: await ignoreStandings(repository, [...tool.ignores, ...scrivIgnoreRules], project),
    tool,
  };
}

/** The ones missing, which setup writes. */
export const missing = <Wanted>(standings: readonly Standing<Wanted>[]): Wanted[] =>
  standings.filter(({ state }) => state === 'missing').map(({ wanted }) => wanted);

/** Whether everything is as wanted. */
export const complete = (setup: MergeSetup): boolean =>
  [...setup.rules, ...setup.keys, ...setup.ignores].every(({ state }) => state === 'present');

/** The comment setup writes above the lines it adds to `.gitattributes`. */
export const rulesComment =
  '# Scrivener projects merge and diff with scriv-tools: see scriv-tools git status.';

/** A key that setup could not set. */
export interface KeyFailure {
  /** The key. */
  key: DriverKey;
  /** Why it could not. */
  reason: string;
}

/** What setup wrote, and the keys git would not set. */
export interface SetupWritten {
  /** `.gitattributes`, when setup added lines to it. */
  attributes?: string;
  /** Each `.gitattributes` whose lines setup changed, with `replace`. */
  replaced: string[];
  /** `.gitignore`, when setup added lines to it. */
  ignores?: string;
  /** The keys that setup set. */
  keys: DriverKey[];
  /** The keys that setup could not set, each with the reason. */
  failed: KeyFailure[];
}

/** The keys set differently, which setup replaces only when told to. */
export const differing = (setup: MergeSetup): { wanted: DriverKey; found: string }[] =>
  setup.keys.flatMap((standing) => (standing.state === 'different' ? [standing] : []));

/** The lines of the rules missing, which setup writes. */
const missingLines = (standings: readonly Standing<{ line: string }>[]) =>
  missing(standings).map(({ line }) => line);

/**
 * Adds `lines` under `comment` at the end of the file at `path` in the worktree, and gives the
 * file. None for no lines.
 */
async function appendLines(
  repository: Repository,
  path: string,
  comment: string,
  lines: readonly string[],
): Promise<string | undefined> {
  if (lines.length === 0) {
    return undefined;
  }
  const file = join(repository.top, path);
  const calls = repository.fs.promises;
  const read: string | undefined = await calls.readFile(file, 'utf8').catch(() => undefined);
  const before = read ?? '';
  const gap = before === '' || before.endsWith('\n') ? '' : '\n';
  await calls.writeFile(file, `${before}${gap}${[comment, ...lines].join('\n')}\n`);
  return file;
}

/** The files, by their paths from the top, that setup writes, and with `replace` changes. */
const filesWritten = (setup: MergeSetup, replace: boolean): string[] => [
  ...(missing(setup.rules).length > 0 ? [RULE_FILES.attributes.name] : []),
  ...(missing(setup.ignores).length > 0 ? [RULE_FILES.ignore.name] : []),
  ...(replace ? filesOf(ruleReplacements(setup)) : []),
];

/** Those of the files that setup writes that are links, which it refuses to write. */
export async function linkedFiles(setup: MergeSetup, replace: boolean): Promise<string[]> {
  const linked: string[] = [];
  for (const file of filesWritten(setup, replace)) {
    if (await isLink(setup.repository, file)) {
      linked.push(file);
    }
  }
  return linked;
}

/** The keys that setup sets: each missing key, and with `replace`, each key set differently. */
const keysToSet = (setup: MergeSetup, replace: boolean): DriverKey[] => [
  ...missing(setup.keys),
  ...(replace ? differing(setup).map(({ wanted }) => wanted) : []),
];

/**
 * What {@link writeMergeSetup} would write for `setup`, with nothing written: the files it would add
 * lines to, and the keys it would set. Nothing has failed, so `failed` is empty.
 */
export function plannedMergeSetup(setup: MergeSetup, replace = false): SetupWritten {
  const file = (rules: readonly Standing<{ line: string }>[], name: string) =>
    missing(rules).length > 0 ? join(setup.repository.top, name) : undefined;
  const attributes = file(setup.rules, '.gitattributes');
  const ignores = file(setup.ignores, '.gitignore');
  const replaced = replace ? filesOf(ruleReplacements(setup)) : [];
  return {
    ...(attributes && { attributes }),
    ...(ignores && { ignores }),
    replaced: replaced.map((name) => join(setup.repository.top, name)),
    keys: keysToSet(setup, replace),
    failed: [],
  };
}

/**
 * Writes what `setup` lacks: the missing lines at the end of the worktree's `.gitattributes` and
 * `.gitignore`, and the missing keys in the repository's own config. With `replace`, it sets a key
 * set differently to its value too, and makes each of `ruleReplacements`. Otherwise it leaves that
 * key, and a rule given differently, as they are. Run again, it writes nothing.
 *
 * @throws LinkedRulesError When a file that it would write is a link. It wrote nothing then.
 */
export async function writeMergeSetup(setup: MergeSetup, replace = false): Promise<SetupWritten> {
  const { repository } = setup;
  const [linked] = await linkedFiles(setup, replace);
  if (linked !== undefined) {
    throw new LinkedRulesError(join(repository.top, linked));
  }
  const replaced = replace ? await replaceLines(repository, ruleReplacements(setup)) : [];
  const written: SetupWritten = { replaced, keys: [], failed: [] };
  const attributes = await appendLines(
    repository,
    '.gitattributes',
    rulesComment,
    missingLines(setup.rules),
  );
  if (attributes) {
    written.attributes = attributes;
  }
  const ignores = await appendLines(
    repository,
    '.gitignore',
    ignoreComment(setup.tool),
    missingLines(setup.ignores),
  );
  if (ignores) {
    written.ignores = ignores;
  }
  for (const key of keysToSet(setup, replace)) {
    // isomorphic-git fails with an Error, whose message is the reason.
    const reason = await setConfig({ ...at(repository), path: key.key, value: key.value }).then(
      () => undefined,
      (failure: Error) => failure.message,
    );
    if (reason === undefined) {
      written.keys.push(key);
    } else {
      written.failed.push({ key, reason });
    }
  }
  return written;
}

/** How {@link setUpGit} sets a repository up. */
export interface GitSetupOptions {
  /**
   * Also sets each driver key that has a different value, and changes each `.gitattributes` line
   * that gives a `.scriv` file a different merge or diff. False by default, which leaves both as
   * they are.
   */
  replace?: boolean;
  /** The tool that sets the repository up, with the lines that it needs. scriv-tools by default. */
  tool?: SetupTool;
  /**
   * The one project whose paths decide what the repository lacks, by the path of its `.scriv` from the
   * top. Each project that git tracks by default.
   */
  project?: string;
}

/**
 * Sets up the git repository that a folder is in, so that git merges and diffs Scrivener projects
 * with scriv-tools. It reads what the repository has, and writes what it lacks: lines at the end of
 * the worktree's `.gitattributes` and `.gitignore`, and keys in the repository's own git config. On a
 * repository that is set up, it writes nothing.
 *
 * @param folder - A folder in the repository.
 * @param options - Whether to replace what has a different value, and the tool that sets it up.
 * @returns The files and keys it wrote, and each key that it could not set, with the reason.
 * @throws NotARepositoryError When the folder is in no git repository.
 * @throws ProjectIsTopError When the top of the repository is a `.scriv`.
 * @throws LinkedRulesError When a file that it would write is a link.
 *
 * @example
 * ```ts
 * const { attributes, keys } = await setUpGit('/projects/novel');
 * ```
 */
export const setUpGit = async (
  folder: string,
  { replace = false, tool, project }: GitSetupOptions = {},
): Promise<SetupWritten> =>
  writeMergeSetup(await readMergeSetup(folder, driverProgram, tool, project), replace);
