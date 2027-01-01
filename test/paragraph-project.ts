import { fixtureFiles } from './fixture.ts';
import { readParagraphs } from '../src/edit/edit-pieces.ts';
import { readForEditing } from '../src/edit/editable.ts';
import { openInMemory } from '../src/project/project.ts';
import type { Project } from '../src/project/project.ts';

/** Opens a new project in memory whose one item, A, holds `text`. */
export async function opened(text: string): Promise<Project> {
  const { dir, files } = fixtureFiles({ items: [{ id: 'A', title: 'A', text }] });
  return await openInMemory(dir, files);
}

/** Item A's paragraphs, as a read of the project for edits holds them. */
export const held = async (project: Project) =>
  readParagraphs(project, await (await readForEditing(project)).documents.promises.text('A'));
