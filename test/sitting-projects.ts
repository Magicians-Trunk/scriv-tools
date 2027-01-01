/** The projects that the Scrivener sitting opens, each with its build. */
import * as path from 'node:path';
import { openInMemory } from '../src/project/project.ts';
import { heldFixture } from './held-fixture.ts';
import type { HeldFolder } from './held-fixture.ts';
import type { Building, SittingFiles } from './sitting-build.ts';
import { PROJECT_1_STAGES, startProject1 } from './sitting-project-1.ts';
import { buildProject2 } from './sitting-project-2.ts';
import { buildProject3 } from './sitting-project-3.ts';
import { buildProject4 } from './sitting-project-4.ts';
import { buildProject5 } from './sitting-project-5.ts';

/** A project of the sitting: its name, which its folder takes, and what builds it in memory. */
export interface SittingProject {
  name: string;
  build: () => Promise<Building>;
  /** What builds the rest of a project that `build` only starts, in order. */
  stages?: readonly ((building: Building) => Promise<void>)[];
}

/**
 * Builds a project of the sitting a step at a time: its start, then each of its stages.
 *
 * @yields The project, as it is after each step.
 */
export async function* buildSteps({
  build,
  stages = [],
}: SittingProject): AsyncGenerator<Building> {
  const building = await build();
  yield building;
  for (const stage of stages) {
    await stage(building);
    yield building;
  }
}

/** The projects, in the order that the sitting opens them. */
export const SITTING_PROJECTS: readonly SittingProject[] = [
  { name: 'sitting-1', build: startProject1, stages: PROJECT_1_STAGES },
  { name: 'sitting-2', build: buildProject2 },
  { name: 'sitting-3', build: buildProject3 },
  { name: 'sitting-4', build: buildProject4 },
  { name: 'sitting-5', build: buildProject5 },
];

/** The committed files of a project of the sitting, by its name. */
export const committedFiles = (name: string): HeldFolder =>
  heldFixture(path.join('scrivener-sitting', `${name}.scriv`));

/**
 * Opens the committed copy of a project of the sitting. `made-fixtures.test.ts` holds each file of
 * it to what the build writes, so a test that reads a project needs no build of its own.
 *
 * @param name - The project's name.
 */
export async function committedProject(name: string): Promise<SittingFiles> {
  const { dir, held } = committedFiles(name);
  const files = held();
  return { project: await openInMemory(dir, files), files };
}
