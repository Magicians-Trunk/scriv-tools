/**
 * The ignore rules a repository needs for Scrivener projects: the `.gitignore` lines that keep
 * what tools leave beside a `.scriv` out of commits, and what a repository has of them. That is
 * their temporary files, which nothing of ours writes inside a `.scriv`.
 */
import ignore from 'ignore';
import type { Standing } from './rule-standings.ts';
import type { Repository } from '@magicians/git-repository';
import { linesFor, pathFrom } from './rule-files.ts';

/** One `.gitignore` line, and why a repository with Scrivener projects needs it. */
export interface IgnoreRule {
  /** The line as `.gitignore` holds it. */
  line: string;
  /** A path the line applies to, to ask git whether a repository ignores it. */
  sample: string;
  /** What the line does. */
  what: string;
}

/** The `.gitignore` lines for what scriv-tools leaves beside Scrivener projects that no commit needs. */
export const scrivIgnoreRules: readonly IgnoreRule[] = [
  {
    line: '**/*.scriv.*.scriv-tools-writing',
    sample: 'a.scriv.0f1e2d3c-4b5a-4978-8a6b-5c4d3e2f1a0b.scriv-tools-writing',
    what: 'Keeps out of commits the temporary files scriv-tools writes beside a project while it saves it. A save cut short leaves them behind, and the next save stops until they go.',
  },
];

/** A tool whose command line sets up a repository: scriv-tools, or one built on it. */
export interface SetupTool {
  /** The name of its command, which the comment in `.gitignore` and each fix name. */
  name: string;
  /** The `.gitignore` lines that it needs besides those of scriv-tools. */
  ignores: readonly IgnoreRule[];
}

/** scriv-tools, which needs its own lines alone. */
export const SCRIV_TOOLS: SetupTool = { name: 'scriv-tools', ignores: [] };

/** The comment setup writes above the lines it adds to `.gitignore`. */
export const ignoreComment = ({ name }: SetupTool) =>
  `# What tools leave beside Scrivener projects that no commit needs: see ${name} git status.`;

/**
 * Where a repository stands on `rule`, by whether git ignores its sample path, from the
 * `.gitignore` files on its way and the git folder's `info/exclude`. The last line that matches
 * decides, and a deeper file's lines come after those above it. A line that un-ignores the path,
 * which starts with `!`, counts as set differently.
 */
export async function ignoreStanding(
  repository: Repository,
  rule: IgnoreRule,
): Promise<Standing<IgnoreRule>> {
  const { folders, info } = await linesFor(repository, 'ignore', rule.sample);
  const deciding = [...info, ...folders].findLast((line) => {
    const pattern = line.text.startsWith('!') ? line.text.slice(1) : line.text;
    return ignore().add(pattern).ignores(pathFrom(line.folder, rule.sample));
  });
  if (deciding === undefined) {
    return { wanted: rule, state: 'missing' };
  }
  if (!deciding.text.startsWith('!')) {
    return { wanted: rule, state: 'present' };
  }
  const found = `${deciding.file}:${deciding.number}:${deciding.text}`;
  return { wanted: rule, state: 'different', found };
}
