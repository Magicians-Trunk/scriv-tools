/** The places in the binder that a new heading can take, before the compile decides which of them fit. */
import { emptyMetadata, newBinderItem } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { setItemMetadata } from '../binder/item-metadata.ts';
import { compileScopeSchema } from './compile-settings.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { flatten, indexBinder } from '../project/project.ts';
import type { DocumentPlace, Placed } from './document-places.ts';

/** A place that a new heading can take, and the item whose label, status and TargetFile it takes. */
export interface Candidate extends Placed {
  /** The items that must move in the binder to be the new document's subdocuments. */
  moves: string[];
  /** How far up the binder it is, as `PlaceChoice` gives it. */
  level: number;
  /** The binder ID of the item that holds it there. */
  into: string;
}

/** The title the probe's item takes, to find where the compile writes a title. */
export const PROBE_TITLE = 'New document';

/**
 * The list collections a new item beside or in `like` joins: those that hold `like`. A search
 * collection's items come from its search, which no new item can be known to match.
 */
export const collectionsOf = (model: ScrivenerModel, like: BinderItem) =>
  model.project.collections
    .filter(({ type, binderIds }) => type === 'Arbitrary' && binderIds?.includes(like.id))
    .map(({ id }) => id);

/**
 * A new text item that takes the label, status and compile flag of `like`, which the compile's
 * filter reads, and the file's path as its TargetFile. Where `like` has no metadata, the flag is the
 * one that the compile's scope takes.
 */
function newItem(
  { settings: { scope } }: ScrivenerModel,
  like: BinderItem,
  field: string | undefined,
  file: string,
): BinderItem {
  const item = newBinderItem('Text', PROBE_TITLE);
  const { labelId, statusId, includeInCompile } = like.metadata ?? {
    ...emptyMetadata(),
    includeInCompile: scope === compileScopeSchema.enum.Included,
  };
  const custom = field === undefined ? {} : { [field]: file };
  setItemMetadata(
    item,
    Object.assign(emptyMetadata(), { labelId, statusId, includeInCompile, custom }),
  );
  return item;
}

/**
 * The places a new heading after the compiled text of `current` can take: in it, then after it
 * and after each item above it. An item above it can be followed only where nothing in it comes
 * after `current`. `current` itself, with subdocuments, can be followed only by moving them into
 * the new document.
 */
export function candidatesOf(
  model: ScrivenerModel,
  current: string,
  field: string | undefined,
  file: string,
): Candidate[] {
  const index = indexBinder(model.project.binder);
  const item = index.byId.get(current)!;
  const candidate = (
    place: DocumentPlace,
    like: BinderItem,
    moves: string[],
    level: number,
  ): Candidate => ({
    level,
    place,
    into: 'under' in place ? place.under : index.parents.get(like)!.id,
    item: newItem(model, like, field, file),
    collections: collectionsOf(model, like),
    moves,
  });
  const candidates = [candidate({ under: current }, item, [], 0)];
  let level = 0;
  for (let up = item; index.parents.has(up); up = index.parents.get(up)!) {
    level += 1;
    const inside = flatten([up]);
    const followers = inside.length - 1 - inside.findIndex(({ id }) => id === current);
    const moves = up === item ? item.children.map(({ id }) => id) : [];
    if (followers === 0 || up === item) {
      candidates.push(candidate({ after: up.id }, up, moves, level));
    }
  }
  return candidates;
}
