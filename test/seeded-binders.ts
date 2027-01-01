/** Made-up versions of one binder, each side with its own edits, the same ones for the same seed. */
import { flatten } from '../src/project/project.ts';
import type { BinderItem } from '../src/binder/binder-item.ts';

const STAMP = '2026-01-01 00:00:00 +0000';

const item = (id: string): BinderItem => ({
  id,
  type: 'Text',
  title: id,
  created: STAMP,
  modified: STAMP,
  metadata: { includeInCompile: true, custom: {} },
  keywords: [],
  bookmarks: [],
  children: [],
});

/** Whole numbers below a limit, in the order that a seed gives (Park and Miller's generator). */
export function numbers(seed: number): (limit: number) => number {
  let last = seed;
  return (limit) => {
    last = (last * 48_271) % 2_147_483_647;
    return last % limit;
  };
}

/** The list of items that holds an item, and its place there. */
function placeOf(binder: BinderItem[], id: string) {
  const lists = [binder, ...flatten(binder).map(({ children }) => children)];
  const list = lists.find((each) => each.some((held) => held.id === id))!;
  return { list, at: list.findIndex((held) => held.id === id) };
}

/** A copy of a binder after a side's own edits: moves, removals, additions and new titles. */
function edited(
  base: BinderItem[],
  { side, edits, next }: { side: string; edits: number; next: (limit: number) => number },
): BinderItem[] {
  const binder = structuredClone(base);
  for (let edit = 0; edit < edits; edit += 1) {
    const items = flatten(binder);
    const chosen = items[next(items.length)]!;
    const kind = next(6);
    if (kind === 0) {
      chosen.title = `${chosen.title} by ${side}`;
      continue;
    }
    const { list, at } = placeOf(binder, chosen.id);
    if (kind === 1) {
      list.splice(next(list.length + 1), 0, item(`${side}${edit}`));
      continue;
    }
    if (kind === 2 && items.length > 1) {
      // Its own children go with it, or come up in its place.
      list.splice(at, 1, ...(next(2) === 0 ? chosen.children : []));
      if (binder.length === 0) {
        binder.push(item(`${side}${edit}`));
      }
      continue;
    }
    list.splice(at, 1);
    const under = next(2) === 0 ? binder : flatten(binder)[next(items.length)]?.children;
    const into = under ?? binder;
    into.splice(next(into.length + 1), 0, chosen);
  }
  return binder;
}

/** A base binder of some items, and the two sides that edits of their own made of it. */
export function versionsOf(seed: number, size: number) {
  const next = numbers(seed);
  const base: BinderItem[] = [];
  for (let at = 0; at < size; at += 1) {
    const held = flatten(base);
    const into = next(3) === 0 ? base : (held[next(held.length + 1)]?.children ?? base);
    into.push(item(`b${at}`));
  }
  const edits = 1 + next(size);
  return {
    base,
    ours: edited(base, { side: 'o', edits, next }),
    theirs: edited(base, { side: 't', edits, next }),
  };
}
