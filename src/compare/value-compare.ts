/** The comparison and merge of typed values: settings, lists of things with IDs, and ID orders. */
import type { DocumentText } from '../document/document.ts';
import { markupText } from '../rtf/markup.ts';
import { same } from '../rtf/rich-text.ts';

/** A value that changed, by the keys and indexes that lead to it. */
export interface ValueChange {
  /** The keys and indexes that lead to it from the values compared. */
  path: (string | number)[];
  /** The old value, with rich text as its words, a line for each paragraph. */
  was: unknown;
  /** The new value, with rich text as its words, a line for each paragraph. */
  now: unknown;
}

const isRecord = (value: unknown): value is object =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Rich text held in a value: to compare by its source, and to show as its words. */
const isText = (value: unknown): value is Pick<DocumentText, 'source' | 'paragraphs'> =>
  isRecord(value) && 'source' in value && 'paragraphs' in value;

function shown(value: unknown): unknown {
  if (!isText(value)) {
    return value;
  }
  return value.paragraphs.map(({ content }) => markupText(content)).join('\n');
}

/** Every leaf of two values that differs. */
export function valueChanges(
  was: unknown,
  now: unknown,
  path: (string | number)[] = [],
): ValueChange[] {
  if (same(was, now)) {
    return [];
  }
  if (isRecord(was) && isRecord(now) && !isText(was) && !isText(now)) {
    const old = new Map(Object.entries(was));
    const next = new Map(Object.entries(now));
    return [...new Set([...old.keys(), ...next.keys()])].flatMap((key) =>
      valueChanges(old.get(key), next.get(key), [...path, key]),
    );
  }
  if (Array.isArray(was) && Array.isArray(now) && was.length === now.length) {
    return was.flatMap((held, at) => valueChanges(held, now[at], [...path, at]));
  }
  return [{ path, was: shown(was), now: shown(now) }];
}

/** A value that a thing holds, by the keys that lead to it. */
export interface HeldValue {
  /** The keys that lead to it. */
  path: string[];
  /** The value, with rich text as its words, a line for each paragraph. */
  value: unknown;
}

/**
 * Every value that a thing holds, by the keys that lead to it. Each thing in a list is a value of
 * its own, with no index, so that one more in the list changes no other. An empty list has none.
 */
export function heldValues(value: unknown, path: string[] = []): HeldValue[] {
  if (value === undefined) {
    return [];
  }
  if (isRecord(value) && !isText(value)) {
    return Object.entries(value).flatMap(([key, held]) => heldValues(held, [...path, key]));
  }
  if (Array.isArray(value) && (value.length === 0 || value.some(isRecord))) {
    return value.map((held) => ({ path, value: held }));
  }
  return [{ path, value: shown(value) }];
}

/** Both sides changed a value, each its own way. */
export interface ValueConflict {
  /** Always `value`, which tells it from other kinds of conflict. */
  kind: 'value';
  /** The keys and indexes that lead to it, from the top of the merge. */
  path: (string | number)[];
  /** The value both sides came from. */
  base: unknown;
  /** Our value, which the merge keeps. */
  ours: unknown;
  /** Their value. */
  theirs: unknown;
}

/** The value of three: the side that changed it. Both, each their own way, is a conflict. */
export function pick<T>(
  base: T,
  ours: T,
  theirs: T,
  path: (string | number)[],
  conflicts: ValueConflict[],
  equal: (a: T, b: T) => boolean = same,
): T {
  if (equal(ours, theirs) || equal(base, theirs)) {
    return ours;
  }
  if (equal(base, ours)) {
    return theirs;
  }
  conflicts.push({ kind: 'value', path, base, ours, theirs });
  return ours;
}

/** A value no one reads, like a selection: the side that changed it, and ours if both did. */
export const pickQuietly = <T>(base: T, ours: T, theirs: T): T =>
  same(base, ours) ? theirs : ours;

/** The named fields of a record, each merged alone. */
export function mergeFields<T extends object>(
  base: T,
  ours: T,
  theirs: T,
  fields: readonly (keyof T)[],
  path: (string | number)[],
  conflicts: ValueConflict[],
): T {
  const merged = { ...ours };
  for (const field of fields) {
    const where = [...path, String(field)];
    merged[field] = pick(base[field], ours[field], theirs[field], where, conflicts);
  }
  return merged;
}

/**
 * Three orders of IDs as one: the order the side that moved things gave, with what only the other
 * side has after what it follows there. `clash` says both moved the same things differently.
 */
export function mergeOrder(base: string[], ours: string[], theirs: string[]) {
  const sides = [base, ours, theirs].map((list) => new Set(list));
  const inEach = (id: string) => sides.every((side) => side.has(id));
  const shared = {
    base: base.filter(inEach),
    ours: ours.filter(inEach),
    theirs: theirs.filter(inEach),
  };
  const oursMoved = !same(shared.ours, shared.base);
  const theirsMoved = !same(shared.theirs, shared.base);
  const clash = oursMoved && theirsMoved && !same(shared.ours, shared.theirs);
  const [lead, other] = theirsMoved && !oursMoved ? [theirs, ours] : [ours, theirs];
  const order = [...lead];
  const [placed, others] = [new Set(lead), new Set(other)];
  for (const [at, id] of other.entries()) {
    if (placed.has(id)) {
      continue;
    }
    let place = at === 0 ? 0 : order.indexOf(other[at - 1]!) + 1;
    while (place < order.length && !others.has(order[place]!)) {
      place += 1;
    }
    order.splice(place, 0, id);
    placed.add(id);
  }
  return { order, clash };
}

/** Lists of things with IDs as one: each thing merged alone, and those removed stay removed. */
export function mergeKeyed<T extends { id: string }>(
  base: readonly T[],
  ours: readonly T[],
  theirs: readonly T[],
  path: (string | number)[],
  conflicts: ValueConflict[],
  equal: (a: T, b: T) => boolean = same,
): T[] {
  const find = (list: readonly T[], id: string) => list.find((each) => each.id === id);
  const ids = (list: readonly T[]) => list.map(({ id }) => id);
  const { order, clash } = mergeOrder(ids(base), ids(ours), ids(theirs));
  if (clash) {
    conflicts.push({ kind: 'value', path, base, ours, theirs });
  }
  const alike = (a: T | undefined, b: T | undefined) =>
    a === undefined || b === undefined ? a === b : equal(a, b);
  return order.flatMap((id) => {
    const held = { base: find(base, id), ours: find(ours, id), theirs: find(theirs, id) };
    if (!held.base) {
      return held.ours ?? held.theirs!;
    }
    const merged = pick(held.base, held.ours, held.theirs, [...path, id], conflicts, alike);
    return merged ?? [];
  });
}
