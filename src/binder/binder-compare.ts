/** A comparison of two versions of a binder, by item ID, as data. */
import { emptyMetadata } from './binder-item.ts';
import type { BinderItem } from './binder-item.ts';
import { adaptiveTitleAsync, flatten, NONE_ID } from '../project/project.ts';
import type { ProjectDocuments } from '../document/document.ts';
import type { Project } from '../project/project.ts';
import type { CustomField, Scrivx } from '../project/scrivx.ts';
import { same } from '../rtf/rich-text.ts';
import { valueChanges } from '../compare/value-compare.ts';

/** One version of a project, as read: from its folder, or from a revision in git. */
export interface ProjectVersion {
  /** The project, as read. */
  project: Project;
  /** Its documents, as promises, which a comparison and a merge read them through. */
  documents: ProjectDocuments;
}

/** Where an item is in a binder: its parent, none at the top, its place there, and its path. */
export interface ItemPlace {
  /** The item. */
  item: BinderItem;
  /** Its parent's ID, `undefined` at the top of the binder. */
  parent: string | undefined;
  /** Its place among its parent's children, from 0. */
  index: number;
  /** The titles that lead to it, its own last. */
  path: string[];
}

/**
 * Every item of a binder by ID, with where it is. It reads the synopsis and the text only of an item
 * with no title.
 *
 * @param version - The project and its documents, for the titles of untitled items.
 * @returns Each item's place, by its ID.
 */
export async function binderPlaces({
  project,
  documents,
}: ProjectVersion): Promise<Map<string, ItemPlace>> {
  const places = new Map<string, ItemPlace>();
  const walk = async (items: BinderItem[], parent: string | undefined, above: string[]) => {
    for (const [index, item] of items.entries()) {
      const path = [...above, await adaptiveTitleAsync(item, documents.promises)];
      places.set(item.id, { item, parent, index, path });
      await walk(item.children, item.id, path);
    }
  };
  await walk(project.binder, undefined, []);
  return places;
}

/**
 * What of an item a reader can see: no stamps, no selections, and nothing of how Scrivener showed it.
 *
 * @param item - The item.
 * @returns Its fields that a comparison goes by.
 */
export function itemFace(item: BinderItem) {
  const { metadata = emptyMetadata(), keywords, bookmarks, type } = item;
  const { notesTextSelection: _selection, ...held } = metadata;
  return {
    /** What kind of item it is. */
    type,
    /** The binder title. `undefined` when the item is untitled. */
    title: item.title,
    /** How Scrivener shows the item's subdocuments when a person selects it. */
    groupMode: item.groupMode,
    /** Scrivener's `BinderSeparator` flag. */
    binderSeparator: item.binderSeparator,
    /** Its label, status, section type, custom fields and the rest, without the selection in its notes. */
    metadata: held,
    /** The IDs of the item's keywords. */
    keywords,
    /** Its bookmarks, as the Inspector lists them. */
    bookmarks,
    /** The document template that new subdocuments come from. */
    defaultChildTemplateId: item.defaultChildTemplateId,
    /** The mode that a person writes the text in: `Script`, or `undefined` for ordinary text. */
    textMode: item.textSettings?.textMode,
    /** The item's own writing target. */
    target: item.textSettings?.target,
  };
}

/** A field of an item that changed, by what the project calls it and its values. */
export interface FieldChange {
  /** The field, as the project names it. */
  field: string;
  /** Its value before. */
  was: unknown;
  /** Its value after. */
  now: unknown;
  /** The custom field that it is, as each version defines it. None for a field of every item. */
  customField?: {
    /** The field before, if the project had it. */
    was: CustomField | undefined;
    /** The field after, if the project has it. */
    now: CustomField | undefined;
  };
}

/** A thing that the project lists, as an item names it. */
interface Listed {
  id: string;
  name: string;
}

/**
 * What a thing of `list` reads as: its name, with its ID too where another one has that name, so that
 * no two read the same. One that the project does not list reads as its ID.
 */
function nameIn(list: readonly Listed[], id: string): string {
  const name = list.find((each) => each.id === id)?.name ?? id;
  return list.some((each) => each.id !== id && each.name === name) ? `${name} (${id})` : name;
}

/** What a label or a status reads as. None for none. */
const choiceIn = (list: readonly Listed[], id: string | undefined) =>
  id === undefined || id === NONE_ID ? undefined : nameIn(list, id);

/** What a section type reads as. None where the item takes its own from the structure. */
const typeIn = (list: readonly Listed[], id: string | undefined) =>
  id ? nameIn(list, id) : undefined;

/** Things with titles, by name. */
const titled = (things: readonly { id: string; title: string }[]): Listed[] =>
  things.map(({ id, title }) => ({ id, name: title }));

/**
 * What an item's fields read as: IDs as the project names them, the choice of a list field too, and
 * the custom fields apart from the item's own.
 */
export function namedFields(project: Scrivx, item: BinderItem) {
  const { title: _title, metadata, ...face } = itemFace(item);
  const { labelId, statusId, sectionType, custom, ...rest } = metadata;
  const fields = titled(project.customFields);
  const keywords = titled(flatten(project.keywords ?? []));
  const types = project.sectionTypes.definitions;
  return {
    ...face,
    ...rest,
    label: choiceIn(project.labelSettings.labels, labelId),
    status: choiceIn(project.statusSettings.statuses, statusId),
    sectionType: typeIn(types, sectionType?.id),
    subdocumentSectionType: typeIn(types, sectionType?.childDefault),
    keywords: item.keywords.map((id) => nameIn(keywords, id)),
    custom: Object.fromEntries(
      Object.entries(custom).map(([id, value]) => [
        nameIn(fields, id),
        nameIn(
          project.customFields.find((field) => field.id === id)?.listOptions?.options ?? [],
          value,
        ),
      ]),
    ),
  };
}

/** A project's custom field, by the name that a comparison gives it. */
function customFieldNamed({ customFields }: Scrivx, name: string): CustomField | undefined {
  const listed = titled(customFields);
  return customFields.find(({ id }) => nameIn(listed, id) === name);
}

function fieldChanges(was: Project, a: BinderItem, now: Project, b: BinderItem): FieldChange[] {
  const { title: _a, ...before } = itemFace(a);
  const { title: _b, ...after } = itemFace(b);
  if (same(before, after)) {
    return [];
  }
  const changes = valueChanges(namedFields(was, a), namedFields(now, b));
  return changes.map(({ path, was: old, now: next }) => {
    const [kind, name] = path;
    const change: FieldChange = { field: path.join('.'), was: old, now: next };
    return kind === 'custom'
      ? {
          ...change,
          customField: {
            was: customFieldNamed(was, String(name)),
            now: customFieldNamed(now, String(name)),
          },
        }
      : change;
  });
}

/** What became of a binder item. */
export type BinderChange = {
  /** The item's ID. */
  id: string;
  /**
   * The title its binder path shows, which is not always the stored title, from the later
   * version, or the earlier one for a removed item.
   */
  title: string;
  /** The titles that lead to it, its own last. */
  path: string[];
} & (
  | {
      /** The item is only in the later version, or only in the earlier one. */
      kind: 'added' | 'removed';
    }
  | {
      /** It went to a different parent. */
      kind: 'moved';
      /** The path to its parent before. */
      from: string[];
      /** The path to its parent after. */
      to: string[];
      /** Whether it is now anywhere inside the Trash folder. */
      trashed: boolean;
    }
  | {
      /** Its title changed. */
      kind: 'renamed';
      /** Its title before. */
      was: string;
    }
  | {
      /** It changed its place among the same parent's items. */
      kind: 'reordered';
      /** Its place before, from 0. */
      was: number;
      /** Its place after, from 0. */
      now: number;
    }
  | {
      /** Its fields changed. */
      kind: 'changed';
      /** Each field that changed, with its values. */
      fields: FieldChange[];
    }
);

/** A run of items that stay, in the order of both times, by its last item. */
interface Run {
  /** The last item's ID. */
  id: string;
  /** The last item's place before, among those that the parent holds both times. */
  rank: number;
  /** What the run holds: more is better. */
  weight: number;
  /** The run without its last item. */
  last: Run | undefined;
}

/** The run that holds the most, and the first of those that hold as much. */
const heaviest = (runs: Run[]): Run | undefined =>
  runs.reduce<Run | undefined>(
    (best, run) => (best && best.weight >= run.weight ? best : run),
    undefined,
  );

/**
 * The items that changed their order among those of one parent. An item with the same place both
 * times never counts. Of the rest, as few as can count do, so a move of one item past others counts
 * for that item alone. Where that leaves a choice, as where two items trade places, the ones that
 * went up count.
 *
 * @param before - The IDs of the parent's items before, in order.
 * @param after - The IDs of the parent's items after, in order.
 * @returns The IDs that moved, of the items that the parent holds both times.
 */
export function movedAmong(before: string[], after: string[]): Set<string> {
  const now = new Set(after);
  const stayed = before.filter((id) => now.has(id));
  const ranks = new Map(stayed.map((id, rank) => [id, rank]));
  if (
    same(
      stayed,
      after.filter((id) => ranks.has(id)),
    )
  ) {
    return new Set();
  }
  // One more item that stays outweighs every choice between ups and downs, and one more item with
  // the same place outweighs every other.
  const one = stayed.length + 1;
  const samePlace = one * (one + 1);
  /** The best run that ends at each item. */
  const runs: Run[] = [];
  for (const [place, id] of after.entries()) {
    const rank = ranks.get(id);
    if (rank === undefined) {
      continue;
    }
    const down = runs.length > rank ? 1 : 0;
    const last = heaviest(runs.filter((run) => run.rank < rank));
    const own = before[place] === id ? samePlace : one + down;
    runs.push({ id, rank, weight: own + (last?.weight ?? 0), last });
  }
  const moved = new Set(stayed);
  for (let run = heaviest(runs); run; run = run.last) {
    moved.delete(run.id);
  }
  return moved;
}

/** The items that are in the same parent both times and changed their order among those. */
function reordered(was: Map<string, ItemPlace>, now: Map<string, ItemPlace>): Set<string> {
  const before = Map.groupBy(was.keys(), (id) => was.get(id)!.parent);
  const after = Map.groupBy(now.keys(), (id) => now.get(id)!.parent);
  const moved = [...after].flatMap(([parent, ids]) => [
    ...movedAmong(before.get(parent) ?? [], ids),
  ]);
  return new Set(moved);
}

/**
 * Compares two versions' binders: what the new version adds, removes, moves (to the Trash too), renames,
 * reorders or changes.
 *
 * @param was - The version before.
 * @param now - The version after.
 * @returns The changes, in the later version's binder order, then the removed items.
 */
export async function compareBinders(
  was: ProjectVersion,
  now: ProjectVersion,
): Promise<BinderChange[]> {
  const before = await binderPlaces(was);
  const after = await binderPlaces(now);
  const out = reordered(before, after);
  const trash = now.project.binder.find(({ type }) => type === 'TrashFolder');
  const inTrash = new Set(flatten(trash ? [trash] : []).map(({ id }) => id));
  const changes: BinderChange[] = [];
  for (const [id, { item, parent, index, path }] of after) {
    const title = path.at(-1)!;
    const named = { id, title, path };
    const old = before.get(id);
    if (!old) {
      changes.push({ ...named, kind: 'added' });
      continue;
    }
    if (old.parent !== parent) {
      const from = old.path.slice(0, -1);
      const to = path.slice(0, -1);
      changes.push({ ...named, kind: 'moved', from, to, trashed: inTrash.has(id) });
    }
    if (old.item.title !== item.title) {
      changes.push({ ...named, kind: 'renamed', was: old.path.at(-1)! });
    }
    if (out.has(id)) {
      changes.push({ ...named, kind: 'reordered', was: old.index, now: index });
    }
    const fields = fieldChanges(was.project, old.item, now.project, item);
    if (fields.length > 0) {
      changes.push({ ...named, kind: 'changed', fields });
    }
  }
  for (const [id, { path }] of before) {
    if (!after.has(id)) {
      changes.push({ id, title: path.at(-1)!, path, kind: 'removed' });
    }
  }
  return changes;
}
