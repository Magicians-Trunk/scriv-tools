/** The changes of an intake to the binder. */
import { setItem } from '../binder/binder-edit.ts';
import { placeItems } from '../binder/binder-place.ts';
import type { ProjectStyle } from '../project/project-styles.ts';
import { sectionTypeName } from '../project/project.ts';
import { hold, placeFor } from './held-items.ts';
import type { Intake } from './intake-files.ts';

/** Puts the items that the intake makes in the binder, in order, and changes those it holds. */
export function commit(intake: Intake, styles: ProjectStyle[]): void {
  const { model, made, changes, items, field } = intake;
  const { project } = model;
  project.styles.splice(0, project.styles.length, ...styles);
  for (const placement of made) {
    const where = placeFor(project, items, placement);
    placeItems(project, [placement.item], where);
    hold(items, placement.item, where.parent, field);
  }
  for (const { item, title, sectionType } of changes) {
    const section = sectionTypeName(project, sectionType);
    setItem(project, item, {
      ...(title === undefined ? {} : { title }),
      ...(section === undefined ? {} : { section }),
    });
  }
}
