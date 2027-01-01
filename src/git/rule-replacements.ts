/**
 * The changes that `git setup --replace` makes to the `.gitattributes` lines that give a `.scriv`
 * file another merge or diff than scriv-tools' rules, and the write of them.
 */
import { basename, join } from 'node:path';
import type { Repository } from '@magicians/git-repository';
import { attributePatternMatches, isAbout, lineParts, pathFrom, RULE_FILES } from './rule-files.ts';
import type { RuleLine } from './rule-files.ts';
import type { MergeSetup } from './merge-rules.ts';
import type { RuleStanding } from './rule-standings.ts';
import type { AttributeRule } from './setup-rules.ts';

/**
 * A change to a `.gitattributes` line that gives a `.scriv` file another merge or diff, which setup
 * makes with `replace`: the line's attributes changed, where its pattern is the rule's, or the
 * rule's line added after it otherwise, so that the rule wins for `.scriv` files and the line still
 * applies to the rest.
 */
export interface RuleReplacement {
  /** The rules it makes present: more than one where one line changes for each of them. */
  rules: AttributeRule[];
  /** The line that gives the other value. */
  line: RuleLine;
  /** Whether the line changes, or the rule's line goes after it. */
  kind: 'change' | 'add after';
  /** The line that setup writes. */
  text: string;
}

/**
 * The changes that setup makes with `replace` to the rules that give a `.scriv` file another merge
 * or diff. A line that gives both changes once. A rule that the git folder's own `info/attributes`
 * gives is left for the person to change, and so is one of a file inside the `.scriv`, where the rule's
 * pattern matches nothing.
 */
export function ruleReplacements(setup: MergeSetup): RuleReplacement[] {
  const replacements: RuleReplacement[] = [];
  for (const standing of setup.rules) {
    const next = replacementOf(standing);
    const same = replacements.find(
      ({ kind, line }) =>
        kind === 'change' &&
        next?.kind === 'change' &&
        line.file === next.line.file &&
        line.number === next.line.number,
    );
    if (same) {
      same.rules.push(standing.wanted);
      same.text = changedText(same.line, same.rules);
    } else if (next) {
      replacements.push(next);
    }
  }
  return replacements;
}

/** The text of `line` with the value of each of `rules` in place of what it gives their attributes. */
function changedText(line: RuleLine, rules: readonly AttributeRule[]): string {
  const { pattern, given } = lineParts(line.text);
  const kept = given.filter((one) => !rules.some(({ attribute }) => isAbout(one, attribute)));
  return [pattern, ...kept, ...rules.map(({ attribute, value }) => `${attribute}=${value}`)].join(
    ' ',
  );
}

/** The change that setup makes with `replace` to one rule, if any. */
export function replacementOf(standing: RuleStanding): RuleReplacement | undefined {
  if (standing.state !== 'different') {
    return undefined;
  }
  const { wanted: rule, line } = standing;
  if (basename(line.file) !== RULE_FILES.attributes.name) {
    return undefined;
  }
  const { pattern } = lineParts(rule.line);
  if (lineParts(line.text).pattern !== pattern) {
    if (!attributePatternMatches(pattern, pathFrom(line.folder, rule.sample))) {
      return undefined;
    }
    return { rules: [rule], line, kind: 'add after', text: rule.line };
  }
  return { rules: [rule], line, kind: 'change', text: changedText(line, [rule]) };
}

/** Each file that `replacements` change, as a path from the top. */
export const filesOf = (replacements: readonly RuleReplacement[]) => [
  ...new Set(replacements.map(({ line }) => line.file)),
];

/** Makes `replacements` in the worktree's files, and gives each file it wrote. */
export async function replaceLines(
  repository: Repository,
  replacements: readonly RuleReplacement[],
): Promise<string[]> {
  const calls = repository.fs.promises;
  const written: string[] = [];
  for (const name of filesOf(replacements)) {
    const file = join(repository.top, name);
    const lines = (await calls.readFile(file, 'utf8')).split('\n');
    // From the last line up, so that an added line moves none of those still to change.
    const here = replacements
      .filter(({ line }) => line.file === name)
      .toSorted((one, other) => other.line.number - one.line.number);
    for (const { line, kind, text } of here) {
      const index = line.number - 1;
      const end = lines[index]!.endsWith('\r') ? '\r' : '';
      lines.splice(
        kind === 'change' ? index : index + 1,
        kind === 'change' ? 1 : 0,
        `${text}${end}`,
      );
    }
    await calls.writeFile(file, lines.join('\n'));
    written.push(file);
  }
  return written;
}
