/** The project as it compiled before the compile left some of its items out. */
import type { BinderItem } from '../binder/binder-item.ts';
import { emptyMetadata } from '../binder/binder-item.ts';
import { writtenContents } from '../compile/compile-contents.ts';
import { compileScopeSchema } from '../compile/compile-settings.ts';
import { compileInput } from '../project/model.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { flatten } from '../project/project.ts';

/** Where an item that has no place in the Draft folder goes: after an item, or under it, at its start. */
export interface ItemPlace {
  /** The binder ID of the item. */
  by: string;
  isUnder: boolean;
}

/** An item with Include in Compile on or off, and with those under it. */
function including(item: BinderItem, isTaken: (item: BinderItem) => boolean): BinderItem {
  const metadata = { ...emptyMetadata(), ...item.metadata, includeInCompile: isTaken(item) };
  return { ...item, metadata, children: item.children.map((child) => including(child, isTaken)) };
}

/** The items without some of them, whose children go with them. */
const without = (items: readonly BinderItem[], out: ReadonlyMap<string, unknown>): BinderItem[] =>
  items
    .filter(({ id }) => !out.has(id))
    .map((item) => ({ ...item, children: without(item.children, out) }));

/** The items with each of some at its place, in order. */
function placedAmong(
  items: readonly BinderItem[],
  placed: readonly { item: BinderItem; place: ItemPlace }[],
): BinderItem[] {
  return items.flatMap((item) => {
    const at = (isUnder: boolean) =>
      placed
        .filter(({ place }) => place.by === item.id && place.isUnder === isUnder)
        .map((each) => each.item);
    return [
      { ...item, children: [...at(true), ...placedAmong(item.children, placed)] },
      ...at(false).flatMap((each) => placedAmong([each], placed)),
    ];
  });
}

/**
 * A model that compiles some items that the project's compile leaves out.
 *
 * @param model - The project's model.
 * @param ids - The binder IDs of the items.
 * @param places - Where each of them goes that is outside of the Draft folder.
 */
export async function withLeftOut(
  model: ScrivenerModel,
  ids: ReadonlySet<string>,
  places: ReadonlyMap<string, ItemPlace>,
): Promise<ScrivenerModel> {
  const { project, settings } = model;
  const { filter, scope, ...rest } = settings;
  const { Included } = compileScopeSchema.enum;
  const isByItems = filter === undefined && scope === Included;
  const { metadata, sections } = await writtenContents(compileInput(model));
  const listed = metadata === undefined ? sections : [metadata, ...sections];
  const taken = new Set(listed.map(({ item }) => item.id));
  const isTaken = ({ id, metadata: own }: BinderItem) =>
    ids.has(id) || (isByItems ? own?.includeInCompile === true : taken.has(id));
  const placed = flatten(project.binder).flatMap((item) => {
    const place = places.get(item.id);
    return place === undefined ? [] : [{ item: { ...item, children: [] }, place }];
  });
  const order = [...places.keys()];
  placed.sort((a, b) => order.indexOf(a.item.id) - order.indexOf(b.item.id));
  const binder = placedAmong(without(project.binder, places), placed);
  return {
    ...model,
    project: { ...project, binder: binder.map((item) => including(item, isTaken)) },
    settings: { ...rest, scope: Included },
  };
}
