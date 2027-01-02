/** A project with a change set in it, to compile it before anything is saved. */
import type { Project } from '../project/project.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { applyChangeSet } from './apply-change-set.ts';
import type { ChangeSet } from './change-set.ts';
import { documentsWith } from './changed-model.ts';

/**
 * The model with the change set in it. The model itself stays as it is.
 *
 * @param model - The project now.
 * @param set - The change set.
 * @param committed - The project that the change set starts from, which has the styles of its texts.
 */
export function withSet(
  model: ScrivenerModel,
  set: ChangeSet,
  committed: Project = model.project,
): ScrivenerModel {
  const { binder, styles } = model.project;
  const project = { ...model.project, binder: structuredClone(binder), styles: [...styles] };
  const changes = applyChangeSet({ project, documents: model.documents }, set, committed);
  const documents = documentsWith(model.documents, {
    text: (id, part = 'content') => changes.get(id)?.[part],
    synopsis: (id) => changes.get(id)?.synopsis,
  });
  return { ...model, project, documents };
}
