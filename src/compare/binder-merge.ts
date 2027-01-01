/**
 * A three-way merge of a project's binder on its model. Items merge by ID: each field alone, each
 * item's parent alone, each parent's order alone. The binder's own folders merge by kind.
 */
import { BINDER_FOLDERS, emptyMetadata } from '../binder/binder-item.ts';
import type { BinderItem, ItemMetadata, Target, TextSettings } from '../binder/binder-item.ts';
import { changedMetadata } from '../binder/item-metadata.ts';
import { itemFace } from '../binder/binder-compare.ts';
import { withOurIds } from './one-of-each.ts';
import { stampTime } from '../xml/dates.ts';
import { same } from '../rtf/rich-text.ts';
import { mergeFields, mergeOrder, pick, pickQuietly } from './value-compare.ts';
import type { ValueConflict } from './value-compare.ts';

/** Why an item could not merge. */
export interface BinderConflict {
  /** Always `binder`, which tells it from a value conflict. */
  kind: 'binder';
  /** The ID of the item it is about. `''` when both sides reordered the top of the binder. */
  item: string;
  /** That item's title, as ours has it. `undefined` for the top of the binder. */
  title: string | undefined;
  /** One side removed what the other changed, both moved it, or one moved it inside the other. */
  reason: 'removed' | 'moved' | 'loop' | 'order';
}

/** Which of two stamps is later: ours when they are one moment. */
const later = (ours: string, theirs: string) =>
  stampTime(theirs) > stampTime(ours) ? theirs : ours;

/** An item's own fields, which merge and change one by one. */
export const ITEM_FIELDS = [
  'type',
  'title',
  'groupMode',
  'binderSeparator',
  'keywords',
  'bookmarks',
  'defaultChildTemplateId',
] as const satisfies readonly (keyof BinderItem)[];

/** An item's metadata fields that merge and change one by one. Custom fields go by their IDs. */
export const META_FIELDS = [
  'sectionType',
  'labelId',
  'statusId',
  'includeInCompile',
  'iconFileName',
  'fileExtension',
  'showSynopsisImage',
] as const satisfies readonly (keyof ItemMetadata)[];

/** Custom fields merged one by one. */
function mergeCustom(
  base: Record<string, string>,
  ours: Record<string, string>,
  theirs: Record<string, string>,
  path: (string | number)[],
  conflicts: ValueConflict[],
) {
  const merged: Record<string, string> = {};
  for (const field of new Set(Object.keys({ ...base, ...ours, ...theirs }))) {
    const value = pick(base[field], ours[field], theirs[field], [...path, field], conflicts);
    if (value !== undefined) {
      merged[field] = value;
    }
  }
  return merged;
}

function mergeMetadata(
  base: ItemMetadata = emptyMetadata(),
  ours: ItemMetadata = emptyMetadata(),
  theirs: ItemMetadata = emptyMetadata(),
  path: (string | number)[],
  conflicts: ValueConflict[],
): ItemMetadata {
  const merged = mergeFields(base, ours, theirs, META_FIELDS, path, conflicts);
  const { notesTextSelection: was } = base;
  const selection = pickQuietly(was, ours.notesTextSelection, theirs.notesTextSelection);
  return {
    ...merged,
    custom: mergeCustom(base.custom, ours.custom, theirs.custom, [...path, 'custom'], conflicts),
    ...(selection ? { notesTextSelection: selection } : {}),
  };
}

/** How an item's text was last shown, with `textMode` as its mode and `target` as its target. */
const shownWith = (
  { textSelection }: TextSettings = { textSelection: [0, 0] },
  textMode: string | undefined,
  target: Target | undefined,
): TextSettings => ({
  ...(textMode !== undefined && { textMode }),
  textSelection,
  ...(target && { target }),
});

/** An item's own fields. What is under it merges apart. */
function mergeItem(
  base: BinderItem,
  ours: BinderItem,
  theirs: BinderItem,
  conflicts: ValueConflict[],
): BinderItem {
  const path = ['binder', ours.id];
  const merged = mergeFields(base, ours, theirs, ITEM_FIELDS, path, conflicts);
  const { corkboardAndOutliner } = base;
  const texts = [base.textSettings, ours.textSettings, theirs.textSettings] as const;
  const [was, mine, other] = texts.map((held) => held?.target);
  const target = pick(was, mine, other, [...path, 'target'], conflicts);
  const [wasMode, myMode, otherMode] = texts.map((held) => held?.textMode);
  const textMode = pick(wasMode, myMode, otherMode, [...path, 'textMode'], conflicts);
  const text = pickQuietly(...texts);
  const board = pickQuietly(
    corkboardAndOutliner,
    ours.corkboardAndOutliner,
    theirs.corkboardAndOutliner,
  );
  const { textSettings: _text, corkboardAndOutliner: _board, metadata: _held, ...rest } = merged;
  const metadata = changedMetadata(
    ours.metadata,
    mergeMetadata(base.metadata, ours.metadata, theirs.metadata, [...path, 'metadata'], conflicts),
  );
  return {
    ...rest,
    modified: later(ours.modified, theirs.modified),
    ...(text || target ? { textSettings: shownWith(text, textMode, target) } : {}),
    ...(board ? { corkboardAndOutliner: board } : {}),
    ...(metadata ? { metadata } : {}),
  };
}

/** Each item of a binder by ID, with its parent's. */
function parents(binder: BinderItem[]) {
  const found = new Map<string, { item: BinderItem; parent: string | undefined }>();
  const walk = (items: BinderItem[], parent: string | undefined) => {
    for (const item of items) {
      found.set(item.id, { item, parent });
      walk(item.children, item.id);
    }
  };
  walk(binder, undefined);
  return found;
}

/** Whether an item is as it was, there and in its parent. */
function untouched(
  base: { item: BinderItem; parent: string | undefined },
  side: { item: BinderItem; parent: string | undefined },
) {
  return base.parent === side.parent && same(itemFace(base.item), itemFace(side.item));
}

/** What the merge keeps of an item, each side's. */
function keepsItem(
  id: string,
  base: ReturnType<typeof parents>,
  ours: ReturnType<typeof parents>,
  theirs: ReturnType<typeof parents>,
  conflicts: BinderConflict[],
): boolean {
  const [was, mine, other] = [base.get(id), ours.get(id), theirs.get(id)];
  if (!was || (mine && other)) {
    return true;
  }
  const left = mine ?? other;
  if (!left) {
    return false;
  }
  if (untouched(was, left)) {
    return false;
  }
  conflicts.push({ kind: 'binder', item: id, title: left.item.title, reason: 'removed' });
  return true;
}

/** A place in the merged binder where a loop would start: a walk up its parents reaches `id`. */
function loops(id: string, chosen: Map<string, string | undefined>): boolean {
  const seen = new Set<string>();
  let at = chosen.get(id);
  while (at !== undefined && !seen.has(at)) {
    if (at === id) {
      return true;
    }
    seen.add(at);
    at = chosen.get(at);
  }
  return false;
}

/**
 * Merges three binders by item ID, each item in the place and order its sides agree on. The
 * binder's own folders go by kind, under ours' IDs, since a project has one of each.
 *
 * @param base - The binder both sides came from.
 * @param ours - Our binder.
 * @param theirs - Their binder.
 * @param conflicts - Where each item that could not merge goes.
 * @param values - Where each field that could not merge goes.
 * @returns The merged binder.
 */
export function mergeBinder(
  base: BinderItem[],
  ours: BinderItem[],
  theirs: BinderItem[],
  conflicts: BinderConflict[],
  values: ValueConflict[],
): BinderItem[] {
  const was = parents(withOurIds(base, ours, BINDER_FOLDERS));
  const other = parents(withOurIds(theirs, ours, BINDER_FOLDERS));
  const mine = parents(ours);
  const ids = new Set([...mine.keys(), ...other.keys(), ...was.keys()]);
  const kept = new Set([...ids].filter((id) => keepsItem(id, was, mine, other, conflicts)));
  const chosen = new Map<string, string | undefined>();
  for (const id of kept) {
    const a = mine.get(id);
    const b = other.get(id);
    const held = was.get(id);
    if (
      a &&
      b &&
      held &&
      a.parent !== b.parent &&
      held.parent !== a.parent &&
      held.parent !== b.parent
    ) {
      conflicts.push({ kind: 'binder', item: id, title: a.item.title, reason: 'moved' });
    }
    const side = a ?? b!;
    const moved = a && b && held && held.parent === a.parent ? b.parent : side.parent;
    chosen.set(id, moved);
  }
  for (const id of kept) {
    if (loops(id, chosen)) {
      const { item, parent } = mine.get(id)!;
      conflicts.push({ kind: 'binder', item: id, title: item.title, reason: 'loop' });
      chosen.set(id, parent);
    }
  }
  // An item kept under a folder the other side removed brings the folder back.
  for (const id of kept) {
    for (let at = chosen.get(id); at !== undefined && !kept.has(at); at = chosen.get(at)) {
      const { item, parent } = (mine.get(at) ?? other.get(at))!;
      kept.add(at);
      chosen.set(at, parent);
      conflicts.push({ kind: 'binder', item: at, title: item.title, reason: 'removed' });
    }
  }
  const under = (list: ReturnType<typeof parents>) =>
    Map.groupBy(
      [...list.keys()].filter((id) => kept.has(id) && chosen.get(id) === list.get(id)!.parent),
      (id) => chosen.get(id),
    );
  const places = { was: under(was), mine: under(mine), other: under(other) };
  const build = (parent: string | undefined): BinderItem[] => {
    const { order, clash } = mergeOrder(
      places.was.get(parent) ?? [],
      places.mine.get(parent) ?? [],
      places.other.get(parent) ?? [],
    );
    if (clash) {
      const title = parent === undefined ? undefined : mine.get(parent)?.item.title;
      conflicts.push({ kind: 'binder', item: parent ?? '', title, reason: 'order' });
    }
    return order.map((id) => {
      const [a, b, held] = [mine.get(id)?.item, other.get(id)?.item, was.get(id)?.item];
      const item = a && b && held ? mergeItem(held, a, b, values) : (a ?? b)!;
      return { ...item, children: build(id) };
    });
  };
  return build(undefined);
}
