/**
 * Where a repository stands on each `.gitattributes` and `.gitignore` rule, by what git gives the
 * paths of the projects in it.
 */
import { dirname, extname } from 'node:path';
import { listFiles } from 'isomorphic-git';
import { at } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import { commitOf } from '@magicians/git-repository/revision';
import { ignoreStanding } from './ignore-rules.ts';
import type { IgnoreRule } from './ignore-rules.ts';
import { attributeLine, attributeValue, linesFor, RULE_FILES } from './rule-files.ts';
import type { RuleLine } from './rule-files.ts';
import { MADE_UP_PROJECT, ruleIn } from './setup-rules.ts';
import type { AttributeRule } from './setup-rules.ts';

/** Where a repository stands on one rule or key: it has it, lacks it, or has something else. */
export type Standing<Wanted> =
  | { wanted: Wanted; state: 'present' }
  | { wanted: Wanted; state: 'missing' }
  | { wanted: Wanted; state: 'different'; found: string };

/** Where a repository stands on one rule, with the line that gives it something else. */
export type RuleStanding =
  | Exclude<Standing<AttributeRule>, { state: 'different' }>
  | { wanted: AttributeRule; state: 'different'; found: string; line: RuleLine };

/** The value git gives a path's attribute, and the line it comes from, if any. */
interface AttributeGiven {
  value: string;
  line?: RuleLine;
}

/** An attribute, and a path that git gives it to. */
type AttributeAsked = Pick<AttributeRule, 'attribute' | 'sample'>;

/**
 * The value git gives each of the attributes `asked` for its path, and the line it comes from, as
 * {@link mergeAttributes} reads it.
 */
async function attributesGiven(
  repository: Repository,
  asked: readonly AttributeAsked[],
  source?: string,
): Promise<AttributeGiven[]> {
  // A source that names no commit, such as HEAD on a branch with none yet, gives no rules.
  const commit =
    source === undefined ? undefined : await commitOf(repository, source).catch(() => null);
  if (commit === null) {
    return asked.map(() => ({ value: 'unspecified' }));
  }
  const given: AttributeGiven[] = [];
  for (const { attribute, sample } of asked) {
    const { folders, info } = await linesFor(repository, 'attributes', sample, commit);
    const lines = [...folders, ...info];
    const line = attributeLine(lines, attribute, sample);
    given.push({ value: attributeValue(lines, attribute, sample), ...(line && { line }) });
  }
  return given;
}

/**
 * The `merge` attribute git gives each of `paths`, in the order given, read from the committed
 * `.gitattributes` of the commit `source` names when the caller gives one, and from the working
 * tree's otherwise, with the git folder's `info/attributes` after either: `unspecified`, `set`,
 * `unset`, or the driver's name. A source that names no commit gives every path `unspecified`.
 */
export async function mergeAttributes(
  repository: Repository,
  paths: readonly string[],
  source?: string,
): Promise<string[]> {
  const asked = paths.map((sample) => ({ attribute: 'merge', sample }) as const);
  return (await attributesGiven(repository, asked, source)).map(({ value }) => value);
}

/** Where a repository stands on `rule`, by the value git gives its sample path. */
function ruleStanding(rule: AttributeRule, { value, line }: AttributeGiven): RuleStanding {
  if (value === rule.value) {
    return { wanted: rule, state: 'present' };
  }
  // A line at the end of the top's file wins over any other there, and over none in a deeper file.
  if (value === 'unspecified' && (!line || line.file === RULE_FILES.attributes.name)) {
    return { wanted: rule, state: 'missing' };
  }
  // A value other than unspecified comes from a line.
  return { wanted: rule, state: 'different', found: `${rule.attribute}=${value}`, line: line! };
}

/** Whether the top of a repository is a `.scriv`. */
export const isProjectTop = ({ top }: Pick<Repository, 'top'>): boolean =>
  extname(top) === '.scriv';

/**
 * The projects that git tracks in a repository, each by the path of its `.scriv` from the top, or the
 * made-up one where git tracks none.
 */
async function projectsIn(repository: Repository): Promise<string[]> {
  // isomorphic-git reads no index of version 4, whose projects then go by the made-up one.
  const files = await listFiles(at(repository)).catch((): string[] => []);
  const folders = files.filter((file) => extname(file) === '.scrivx').map((file) => dirname(file));
  const projects = [...new Set(folders)].filter((folder) => extname(folder) === '.scriv');
  return projects.length > 0 ? projects : [MADE_UP_PROJECT];
}

/**
 * Where a repository stands on one rule, by where it stands for each project: each different line
 * and a lack once, or that it has the rule where it has it for all.
 */
function standingsOf<Each extends { state: string; found?: string; line?: RuleLine }>(
  each: readonly Each[],
): Each[] {
  const lacking = new Map<string, Each>();
  for (const standing of each.filter(({ state }) => state !== 'present')) {
    const { state, found, line } = standing;
    const key = line === undefined ? `${state} ${found}` : `${line.file}:${line.number}`;
    lacking.set(key, lacking.get(key) ?? standing);
  }
  return lacking.size > 0 ? [...lacking.values()] : each.slice(0, 1);
}

/**
 * Where a repository stands on each of `rules`, by the value git gives the sample path in each
 * project, read from `source`'s committed `.gitattributes` when the caller gives one, as
 * `mergeAttributes` reads.
 *
 * @param project - The one project to ask for, by its path from the top. Each that git tracks by
 *   default.
 */
export async function ruleStandings(
  repository: Repository,
  rules: readonly AttributeRule[],
  { source, project }: { source?: string; project?: string | undefined } = {},
): Promise<RuleStanding[]> {
  const projects = project === undefined ? await projectsIn(repository) : [project];
  const standings: RuleStanding[] = [];
  for (const rule of rules) {
    const asked = projects.map((each) => ruleIn(rule, each));
    const given = await attributesGiven(repository, asked, source);
    standings.push(...standingsOf(asked.map((one, index) => ruleStanding(one, given[index]!))));
  }
  return standings;
}

/** Where a repository stands on each `.gitignore` rule, as {@link ruleStandings} asks. */
export async function ignoreStandings(
  repository: Repository,
  rules: readonly IgnoreRule[],
  project: string | undefined,
): Promise<Standing<IgnoreRule>[]> {
  const projects = project === undefined ? await projectsIn(repository) : [project];
  const standings: Standing<IgnoreRule>[] = [];
  for (const rule of rules) {
    const each: Standing<IgnoreRule>[] = [];
    for (const one of projects) {
      each.push(await ignoreStanding(repository, ruleIn(rule, one)));
    }
    standings.push(...standingsOf(each));
  }
  return standings;
}
