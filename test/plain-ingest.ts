/** A folder taken into a project with no classification, as `item ingest` does without the rules. */
import { withEdits } from '../src/compile/apply-change-set.ts';
import { readForEditing } from '../src/edit/editable.ts';
import { ingestMarkdown } from '../src/markdown/ingest.ts';
import { styleRoles } from '../src/markdown/style-mapping.ts';
import { openInMemory } from '../src/project/project.ts';
import { saveProject } from '../src/project/save.ts';
import { FIELD, ROOT } from './ingested-folder.ts';
import type { Blank } from './ingested-folder.ts';

/** Takes the folder in with no classification, and saves what comes in. */
export async function plainly(held: Blank, format: string) {
  const editing = await readForEditing(await openInMemory(held.dir, held.files));
  const draft = editing.project.binder.find(({ type }) => type === 'DraftFolder')!;
  const roles = styleRoles(editing.project);
  const asked = { format };
  const result = await ingestMarkdown(editing, draft, ROOT, roles, FIELD, undefined, asked);
  if (result.problems.length === 0) {
    const { formats } = result;
    await saveProject(editing.project, {
      documents: await withEdits(editing, new Map(), result.edits),
      ...(formats ? { formats } : {}),
    });
  }
  return result;
}
