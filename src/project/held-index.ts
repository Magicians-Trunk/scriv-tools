/**
 * The index of a binder that a run reads again and again and never changes, made once. A binder that no
 * run holds is indexed at each call, since it can change between two.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import { indexBinder } from './project.ts';
import type { BinderIndex } from './project.ts';

/** The binders that runs hold, each with its index once something asked for it. */
const held = new WeakMap<BinderItem[], { index?: BinderIndex }>();

/** Does `work`, which changes none of the binders, with one index for each. */
export async function holdingBinders<T>(
  binders: readonly BinderItem[][],
  work: () => Promise<T>,
): Promise<T> {
  const own = binders.filter((binder) => !held.has(binder));
  for (const binder of own) {
    held.set(binder, {});
  }
  try {
    return await work();
  } finally {
    for (const binder of own) {
      held.delete(binder);
    }
  }
}

/** Does `work`, which waits on nothing and does not change the binder, with one index for it. */
export function holdingBinder<T>(binder: BinderItem[], work: () => T): T {
  held.set(binder, {});
  try {
    return work();
  } finally {
    held.delete(binder);
  }
}

/** The index of a binder: the one that a run holds, or a new one. */
export function binderIndex(binder: BinderItem[]): BinderIndex {
  const own = held.get(binder);
  return own === undefined ? indexBinder(binder) : (own.index ??= indexBinder(binder));
}
