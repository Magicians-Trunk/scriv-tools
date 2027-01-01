/** The project of part D of the sitting, and the settings and collections that its compiles name. */
import type { Content } from '../src/compile/compile-xml.ts';
import { flatten } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';
import { heldFixture } from './held-fixture.ts';

const groupsProject = heldFixture('scrivener-sitting/sitting-2.scriv');

/** The files of part D's project as the sitting saved it, with what it held at a later step over them. */
export async function groupsFiles(step?: string) {
  const files = groupsProject.held();
  for (const saved of ['setup', ...(step === undefined ? [] : [step])]) {
    await heldFixture(`sitting-results/groups/${saved}`).putIn(files, groupsProject.dir);
  }
  return { dir: groupsProject.dir, files };
}

/** The ID of the one item, or the one collection, with a title. */
export const itemId = (project: Project, title: string) =>
  flatten(project.binder).find((item) => item.title === title)!.id;
export const collectionId = ({ collections }: Project, title: string) =>
  collections.find((collection) => collection.title === title)!.id;

export const contentOf = (project: Project): Content =>
  project.compileSettings!.projectSettings.content!;
