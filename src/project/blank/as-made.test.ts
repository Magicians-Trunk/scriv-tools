import { describe, expect, it } from 'vite-plus/test';
import { projectDocuments } from '../../document/document.ts';
import { memoryFiles } from '../memory-files.ts';
import { createProject } from '../new-project.ts';
import type { NewProjectOptions } from '../new-project.ts';
import type { Project } from '../project.ts';
import { isAsMade } from './as-made.ts';

/** Whether a new project is still as it was made, after a change. */
async function made(change: (project: Project) => void, options: NewProjectOptions = {}) {
  const project = await createProject('/work', 'Book', 'Adas-Mac', memoryFiles(), options);
  change(project);
  return await isAsMade(project, projectDocuments(project.dir, project.files).promises);
}

/** Gives a project a custom field, and a title for its compile. */
function withFieldAndTitle({ customFields, compileSettings }: Project) {
  customFields.push({ id: 'targetfile', type: 'Text', title: 'TargetFile' });
  compileSettings!.projectSettings.metadata!.projectTitle = 'Mine';
}

describe('isAsMade', () => {
  it('holds for a new project, with its links as words or not', async () => {
    expect(await made(() => undefined)).toBe(true);
    expect(await made(() => undefined, { convertLinks: false })).toBe(true);
  });

  it('holds with a custom field and with metadata for the compile', async () => {
    expect(await made(withFieldAndTitle)).toBe(true);
  });

  it('does not hold without compile settings, or with one more item', async () => {
    expect(await made((project) => delete project.compileSettings)).toBe(false);
    expect(await made(({ binder }) => binder.push(structuredClone(binder[0]!)))).toBe(false);
  });
});
