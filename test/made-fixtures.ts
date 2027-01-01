/**
 * The projects in `test/fixtures` that scriv-tools makes, each with what builds it. No file of one
 * comes from another program, but the Markdown that Scrivener compiled. `make-fixture.ts` writes them,
 * and `made-fixtures.test.ts` makes each again and compares.
 */
import { isSittingFile } from '../src/project/sitting-files.ts';
import { makeDescribed } from './described-files.ts';
import { blankFiles } from './fixture-blank.ts';
import { FIXTURES, PENDING_FIXTURES } from './fixture-projects.ts';
import { buildProject } from './project-builder.ts';
import { SAVED_PROJECTS } from './saved-projects.ts';
import { filesOf } from './sitting-build.ts';
import type { Building, SittingFiles } from './sitting-build.ts';
import { buildSteps, SITTING_PROJECTS } from './sitting-projects.ts';
import type { SittingProject } from './sitting-projects.ts';

/** Builds a fixture: its files, by their paths inside its folder. */
export type MakeFixture = () => Promise<Map<string, Uint8Array>> | Map<string, Uint8Array>;

/** The fixtures that a description in `fixtures/described` holds, by their folders. */
export const DESCRIBED = [
  'astral-italics.scriv',
  'check-editor.scriv',
  'headings.scriv',
  'pandoc-syntax',
  'sample-api-reference.scriv',
  'sample-decision-records.scriv',
  'sample-release-notes.scriv',
  'sample-repository-docs.scriv',
  'sample-runbooks.scriv',
  'scrivener-compiles',
  'scrivener-snapshots',
  'sitting-comment-head',
  'sitting-emptied-trash',
  'sitting-formats',
  'sitting-imported-items.scriv',
  'sitting-options',
  'sitting-results',
  'sitting-search-index',
  'sitting-table-edits',
  'sitting-written.scriv',
];

/**
 * The files of a project of the Scrivener sitting, without those that Scrivener keeps for one
 * sitting, such as the window's layout. Scrivener makes them as it opens the project.
 */
export const committedPart = (building: SittingFiles): Map<string, Uint8Array> =>
  new Map([...filesOf(building)].filter(([file]) => !isSittingFile(file)));

/** Builds a project of the Scrivener sitting, and gives its files that the repository holds. */
export async function sittingFiles(project: SittingProject): Promise<Map<string, Uint8Array>> {
  const steps: Building[] = [];
  for await (const building of buildSteps(project)) {
    steps.push(building);
  }
  return committedPart(steps.at(-1)!);
}

/** The folder of a project of the Scrivener sitting in `test/fixtures`. */
export const sittingFolder = ({ name }: SittingProject): string =>
  `scrivener-sitting/${name}.scriv`;

/** What builds each fixture, by its folder in `test/fixtures`. */
export const MADE_FIXTURES: ReadonlyMap<string, MakeFixture> = new Map<string, MakeFixture>([
  ['blank.scriv', blankFiles],
  ...Object.entries({ ...FIXTURES, ...PENDING_FIXTURES, ...SAVED_PROJECTS }).map(
    ([name, spec]): [string, MakeFixture] => [`${name}.scriv`, () => buildProject(name, spec)],
  ),
  ...DESCRIBED.map((name): [string, MakeFixture] => [name, () => makeDescribed(name)]),
  ...SITTING_PROJECTS.map((project): [string, MakeFixture] => [
    sittingFolder(project),
    () => sittingFiles(project),
  ]),
]);
