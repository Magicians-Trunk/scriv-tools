import { compileModel } from '../src/compile/compile.ts';
import { readModel } from '../src/project/model.ts';
import type { openInMemory } from '../src/project/project.ts';

/** The fixture's one document, A. */
export const items = [{ id: 'A', title: 'First', text: 'one words' }];

/** The project's compiled text. */
export const compiled = async (project: Awaited<ReturnType<typeof openInMemory>>) =>
  await compileModel(await readModel(project));
