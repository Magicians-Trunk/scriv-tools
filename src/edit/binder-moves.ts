/** An item taken from its place in a project's binder, and put in another. */
import type { BinderItem } from '../binder/binder-item.ts';
import { NotFoundError } from './edit-pieces.ts';
import { flatten } from '../project/project.ts';
import type { Project } from '../project/project.ts';

/** The items under a parent, or at the top of the binder. */
function childrenOf(project: Project, parent: string | undefined): BinderItem[] {
  if (parent === undefined) {
    return project.binder;
  }
  const found = flatten(project.binder).find(({ id }) => id === parent);
  if (!found) {
    throw new NotFoundError('item', `The binder has no item ${parent}.`);
  }
  return found.children;
}

/** Takes an item from where it is, and gives it back. None in the binder stops. */
export function takeItem(project: Project, id: string): BinderItem {
  const list = [project.binder, ...flatten(project.binder).map(({ children }) => children)];
  const held = list.find((items) => items.some((each) => each.id === id));
  if (!held) {
    throw new NotFoundError('item', `The binder has no item ${id}.`);
  }
  return held.splice(
    held.findIndex((each) => each.id === id),
    1,
  )[0]!;
}

/** Puts an item at a place, or last when the place has gone with what was left out. */
export function putItem(
  project: Project,
  item: BinderItem,
  parent: string | undefined,
  index: number,
) {
  childrenOf(project, parent).splice(index, 0, item);
}
