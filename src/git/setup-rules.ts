/**
 * The rules a repository needs for Scrivener projects: the `.gitattributes` lines that name a merge
 * or a diff for each kind of `.scriv` file, and the local git config that tells git what the drivers
 * they name run.
 */
import { basename } from 'node:path';
import { TITLE_LINE } from '../compare/readable-text.ts';
import { driverProgram, INSTALL_DRIVER } from './driver-program.ts';
import { hookKeys, NOT_THERE } from './styles-hook.ts';

/** One `.gitattributes` line, and why a repository with Scrivener projects needs it. */
export interface AttributeRule {
  /** The line as `.gitattributes` holds it. */
  line: string;
  /** The attribute the line gives. */
  attribute: 'merge' | 'diff';
  /** The attribute's value: the name of the driver. */
  value: string;
  /** A path the line applies to, to ask git which value a repository gives it. */
  sample: string;
  /** What the line does. */
  what: string;
}

/** The `.gitattributes` lines that name a merge for the files of Scrivener projects. */
export const scrivMergeRules: readonly AttributeRule[] = [
  {
    line: '*.scrivx merge=scrivx',
    attribute: 'merge',
    value: 'scrivx',
    sample: 'a.scriv/a.scrivx',
    what: "Merges each project's .scrivx by binder item and field with scriv-tools version merge-scrivx, instead of line by line.",
  },
  {
    line: 'docs.checksum merge=scriv-checksums',
    attribute: 'merge',
    value: 'scriv-checksums',
    sample: 'a.scriv/Files/Data/docs.checksum',
    what: "Merges each project's docs.checksum file by file with scriv-tools version merge-checksums, instead of line by line.",
  },
  {
    line: '**/*.scriv/**/*.rtf merge=scriv-page',
    attribute: 'merge',
    value: 'scriv-page',
    sample: 'a.scriv/Files/Data/a/content.rtf',
    what: 'Merges the text or notes of each page that both sides changed by paragraph and word with scriv-tools version merge-page, instead of line by line.',
  },
  {
    line: '**/*.scriv/Files/Data/*/*.styles merge=scriv-page',
    attribute: 'merge',
    value: 'scriv-page',
    sample: 'a.scriv/Files/Data/a/content.styles',
    what: 'Merges the list of styles of each page that both sides changed with scriv-tools version merge-page, so that it fits the merged text.',
  },
  {
    line: '**/*.scriv/Files/Data/*/*.comments merge=scriv-page',
    attribute: 'merge',
    value: 'scriv-page',
    sample: 'a.scriv/Files/Data/a/content.comments',
    what: 'Merges the comments of each page that both sides changed with scriv-tools version merge-page, so that they fit the merged text.',
  },
  {
    line: '**/*.scriv/Files/styles.xml merge=scriv-styles',
    attribute: 'merge',
    value: 'scriv-styles',
    sample: 'a.scriv/Files/styles.xml',
    what: "Merges each project's styles one by one with scriv-tools version merge-styles, instead of line by line, and keeps each style that a merged page uses.",
  },
  {
    line: '**/*.scriv/Files/search.indexes merge=scriv-search-index',
    attribute: 'merge',
    value: 'scriv-search-index',
    sample: 'a.scriv/Files/search.indexes',
    what: "Keeps this branch's search index where both sides changed it, so that no conflict stays in the file. Scrivener rebuilds it: File > Save and Rebuild Search Indexes.",
  },
];

/** The `.gitattributes` lines that name a diff for the files of Scrivener projects. */
const scrivDiffRules: readonly AttributeRule[] = [
  {
    line: '*.scrivx diff=scriv',
    attribute: 'diff',
    value: 'scriv',
    sample: 'a.scriv/a.scrivx',
    what: "Has git diff, git log -p and git show print each project's .scrivx as the titles of its binder with their fields, instead of XML.",
  },
  {
    line: '**/*.scriv/**/*.rtf diff=scriv',
    attribute: 'diff',
    value: 'scriv',
    sample: 'a.scriv/Files/Data/a/content.rtf',
    what: 'Has git diff, git log -p and git show print the text or notes of each page as its paragraphs, instead of RTF.',
  },
];

/** The project in the sample paths of the rules, where the caller names none. */
export const MADE_UP_PROJECT = 'a.scriv';

/**
 * A rule whose sample is a path of one project, so that git's answer for it is the answer for that
 * project.
 *
 * @param rule - The rule, with a sample of the made-up project.
 * @param project - The project's `.scriv`, by its path from the top of the repository.
 */
export const ruleIn = <Rule extends { sample: string }>(rule: Rule, project: string): Rule => ({
  ...rule,
  sample: `${project}${rule.sample
    .slice(MADE_UP_PROJECT.length)
    .replace(/^\/a(?=\.scrivx$)/, () => `/${basename(project, '.scriv')}`)}`,
});

/** Every `.gitattributes` line that setup writes. */
export const scrivRules: readonly AttributeRule[] = [...scrivMergeRules, ...scrivDiffRules];

/** One local git config key the drivers need, and what it does. */
export interface DriverKey {
  /** The key, such as `diff.scriv.textconv`. */
  key: string;
  /** The value that setup gives it. */
  value: string;
  /** What the key does. */
  what: string;
}

/**
 * The end of the line of each merge driver that runs scriv-tools. Where the program is not there, or
 * lacks the command, it exits with 129. Git 2.42 and newer take that for a driver that died: they
 * stop the merge before it changes a file, and a rebase keeps the commit to do again. Any other
 * exit is git's sign of a conflict, for which git leaves the file as the current side has it, with
 * no mark.
 */
export const DRIVER_STOP = ` || { s=$?; case $s in ${NOT_THERE}) echo 'scriv-tools does not run, so git cannot merge this file. To fix it, ${INSTALL_DRIVER}. Then merge again.' >&2; exit 129;; esac; exit $s; }`;

/**
 * The git config keys for the drivers `.gitattributes` names: the four that run `program`, and
 * the search index's, which runs `true` and so leaves ours as it is. Those of the hooks that complete
 * the lists of styles are there too.
 */
export function driverKeys(program: string = driverProgram): DriverKey[] {
  return [
    {
      key: 'merge.scrivx.name',
      value: 'scriv-tools .scrivx merge',
      what: 'The name git gives the scrivx driver.',
    },
    {
      key: 'merge.scrivx.driver',
      value: `${program} version merge-scrivx %O %A %B %P${DRIVER_STOP}`,
      what: `Has git run ${program} version merge-scrivx, found on PATH, for each .scrivx both sides changed. %P names the file in what it says.`,
    },
    {
      key: 'merge.scriv-checksums.name',
      value: 'scriv-tools docs.checksum merge',
      what: 'The name git gives the scriv-checksums driver.',
    },
    {
      key: 'merge.scriv-checksums.driver',
      value: `${program} version merge-checksums %O %A %B %P${DRIVER_STOP}`,
      what: `Has git run ${program} version merge-checksums, found on PATH, for each docs.checksum both sides changed. %P names the file in what it says.`,
    },
    {
      key: 'merge.scriv-page.name',
      value: 'scriv-tools page merge',
      what: 'The name git gives the scriv-page driver.',
    },
    {
      key: 'merge.scriv-page.driver',
      value: `${program} version merge-page %O %A %B %P${DRIVER_STOP}`,
      what: `Has git run ${program} version merge-page, found on PATH, for each page's RTF, styles or comments both sides changed. %P names the file. The command reads the rest of the page from the commits that git merge joins.`,
    },
    {
      key: 'merge.scriv-styles.name',
      value: 'scriv-tools styles merge',
      what: 'The name git gives the scriv-styles driver.',
    },
    {
      key: 'merge.scriv-styles.driver',
      value: `${program} version merge-styles %O %A %B %P${DRIVER_STOP}`,
      what: `Has git run ${program} version merge-styles, found on PATH, for each Files/styles.xml both sides changed. %P names the file. Where a side removed a style, the command reads the pages that name it from the commits that git merge joins.`,
    },
    ...hookKeys(program),
    {
      key: 'merge.scriv-search-index.name',
      value: 'scriv-tools search index: keeps ours',
      what: 'The name git gives the scriv-search-index driver.',
    },
    {
      key: 'merge.scriv-search-index.driver',
      value: 'true',
      what: 'Has git run true, which leaves the file as this branch has it, for each Files/search.indexes both sides changed. Scrivener rebuilds the index: File > Save and Rebuild Search Indexes.',
    },
  ];
}

/** The git config keys of the `scriv` diff driver, whose text `program` prints. */
export const diffKeys = (program: string = driverProgram): DriverKey[] => [
  {
    key: 'diff.scriv.textconv',
    // git adds the file's path after the value, and a path can start with a dash.
    value: `${program} version textconv --`,
    what: `Has git run ${program} version textconv, found on PATH, for each version of a file that it diffs, and diff the text that the command prints.`,
  },
  {
    key: 'diff.scriv.xfuncname',
    value: TITLE_LINE,
    what: "Has git put the title of the item above each change in a project's .scrivx into the header of the change.",
  },
];
