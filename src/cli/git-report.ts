/** What `git setup` and `git status` say of each rule and key, and how to resolve a difference. */
import { basename } from 'node:path';
import type { IgnoreRule, SetupTool } from '../git/ignore-rules.ts';
import type { MergeSetup } from '../git/merge-rules.ts';
import { RULE_FILES } from '../git/rule-files.ts';
import { replacementOf } from '../git/rule-replacements.ts';
import type { RuleStanding, Standing } from '../git/rule-standings.ts';
import type { DriverKey } from '../git/setup-rules.ts';

/** One rule's line in a report: where the repository stands, and how to resolve a difference. */
function ruleLine(standing: RuleStanding, { name }: SetupTool): string[] {
  const { line } = standing.wanted;
  if (standing.state === 'present') {
    return [`  ok       ${line}`];
  }
  if (standing.state === 'missing') {
    return [`  absent   ${line}`];
  }
  const { sample } = standing.wanted;
  const at = `line ${standing.line.number} of ${standing.line.file}`;
  const keep = 'Or keep it if you want it.';
  let fix = `To fix it, change ${at} to ${line}. ${keep}`;
  if (replacementOf(standing) !== undefined) {
    fix = `To fix it, run ${name} git setup --replace, which changes ${at}. ${keep}`;
  } else if (basename(standing.line.file) === RULE_FILES.attributes.name) {
    fix = `To fix it, take the ${standing.wanted.attribute} out of ${at}, then run ${name} git setup again. ${keep}`;
  }
  return [
    `  differs  ${line}: for ${sample}, git gives ${standing.found}, from ${at}: ${standing.line.text}. The command does not change it.`,
    `           ${fix}`,
  ];
}

/** One key's line in a report: where the repository stands, and how to resolve a difference. */
function keyLine(standing: Standing<DriverKey>, { name }: SetupTool): string[] {
  const { key, value } = standing.wanted;
  if (standing.state === 'present') {
    return [`  ok       ${key} = ${value}`];
  }
  if (standing.state === 'missing') {
    return [`  absent   ${key} = ${value}`];
  }
  return [
    `  differs  ${key} = ${standing.found}. The command does not change it.`,
    `           To fix it, run ${name} git setup --replace, which sets it to ${value}. Or keep it if you want it. git config --show-origin --get ${key} shows the file that sets it.`,
  ];
}

/** One ignore rule's line in a report: where the repository stands, and how to resolve a difference. */
function ignoreLine(standing: Standing<IgnoreRule>): string[] {
  const { line, sample } = standing.wanted;
  if (standing.state === 'present') {
    return [`  ok       ${line}`];
  }
  if (standing.state === 'missing') {
    return [`  absent   ${line}`];
  }
  return [
    `  differs  ${line}: git keeps ${sample} because of ${standing.found}. The command does not change it.`,
    `           To fix it, remove that line, or keep it if you want it. git check-ignore -v --no-index -- ${sample} shows the line that decides.`,
  ];
}

/** Where the repository stands on every rule and key. */
export const setupReport = (setup: MergeSetup) => [
  `.gitattributes rules, for ${setup.top}:`,
  ...setup.rules.flatMap((rule) => ruleLine(rule, setup.tool)),
  `.gitignore rules, for ${setup.top}:`,
  ...setup.ignores.flatMap(ignoreLine),
  'Local git config (git config --local):',
  ...setup.keys.flatMap((key) => keyLine(key, setup.tool)),
];
