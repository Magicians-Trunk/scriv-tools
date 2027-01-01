/**
 * The second fix of a heading changed in place with its text changed too: the item moved to the
 * Trash, and a new document in its place with the heading's title and the changed text. The
 * compile writes both fixes the same, so the change set offers both.
 */
import * as path from 'pathe';
import { emptyMetadata, newBinderItem } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { setCustomValue, setItemMetadata } from '../binder/item-metadata.ts';
import type { DocumentText } from '../document/document.ts';
import { withId } from '../markdown/section-items.ts';
import { indexBinder } from '../project/project.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { besideOf, withDocuments, withoutItems } from './document-places.ts';
import { collectionsOf } from './place-candidates.ts';
import type { DocumentPlace, NewDocument } from './new-documents.ts';
import { explained } from './recompile.ts';
import type { Committed, ReadFile } from './recompile.ts';
import { newItemTargetFile } from './target-file.ts';

/** An item moved to the Trash, and the new document that takes its place. */
export interface Replacing {
  /** The binder ID of the item that moves to the Trash. */
  trash: string;
  /** The new document, right after the item, with the title and text that the changes give. */
  document: NewDocument;
  /** The binder IDs of the item's subdocuments, which move into the new document, in order. */
  moves: string[];
}

/** The replace fix of a tie: an item moved to the Trash, and the new document in its place. */
export interface ReplaceFix extends Replacing {
  /**
   * The place in this fix of each new document of the change set that goes beside or in the item:
   * beside or in the new document in its place instead, in order. Each names its document by its
   * place in the change set's `documents`.
   */
  places: {
    /** The place of the new document in the change set's `documents`. */
    document: number;
    /** Where the new document goes in this fix. */
    place: DocumentPlace;
  }[];
}

/**
 * A new item like `like`, by what the compile reads of it: its type, label, status, compile flag
 * and the section type chosen for it, with `targetFile` as its TargetFile, where it has one.
 */
function itemLike(
  like: BinderItem,
  title: string,
  field: string | undefined,
  targetFile: string | undefined,
): BinderItem {
  const item = newBinderItem(like.type, title);
  const { labelId, statusId, includeInCompile, sectionType } = metadataOf(like);
  const custom = targetFile === undefined ? {} : { [field!]: targetFile };
  setItemMetadata(
    item,
    Object.assign(emptyMetadata(), { labelId, statusId, includeInCompile, sectionType, custom }),
  );
  return item;
}

/** An item's metadata, as the compile reads an item that has none. */
const metadataOf = (item: BinderItem) => ({ ...emptyMetadata(), ...item.metadata });

/** The binder with the item of `id` left with no subdocuments, each item on the way copied. */
function withoutChildren(binder: BinderItem[], id: string): BinderItem[] {
  return binder.map((item) =>
    item.id === id
      ? { ...item, children: [] }
      : { ...item, children: withoutChildren(item.children, id) },
  );
}

/**
 * The item moved to the Trash and a new document in its place, where the project with them
 * compiles to what the file holds for the item's changes: none where it does not.
 *
 * @param committed - The compile at the last commit.
 * @param file - The compiled file, as the compile at the last commit wrote it.
 * @param now - The file's path now.
 * @param markdown - The file's Markdown now.
 * @param id - The binder ID of the item whose heading changed in place.
 * @param title - The title that the changed heading gives.
 * @param text - The text that the item's changes give, run back.
 * @param own - The item's changes: its title's and its text's.
 */
export async function replacement(
  committed: Committed,
  file: ReadFile,
  now: string,
  markdown: string,
  id: string,
  title: string,
  text: DocumentText,
  own: CompiledChange[],
): Promise<Replacing | undefined> {
  const { model, field } = committed;
  const like = indexBinder(model.project.binder).byId.get(id)!;
  const value = field === undefined ? undefined : metadataOf(like).custom[field];
  const inOutput = path.relative(committed.output, now);
  const came = own.flatMap(({ now: at }) => (at ? [markdown.slice(at.start, at.end)] : []));
  const newId = committed.newIds(inOutput, [id, ...came].join('\n\n'), []);
  const item = withId(itemLike(like, title, field, value), newId);
  const collections = collectionsOf(model, like);
  const place = { after: id };
  // The item's subdocuments move into the new document, so that they stay out of the Trash.
  const binder = withoutChildren(model.project.binder, id);
  const emptied = { ...model, project: { ...model.project, binder } };
  // The binder that leaves the item out compiles only what is included.
  const included = { ...item, metadata: { ...metadataOf(item), includeInCompile: true } };
  const replaced = withDocuments(
    withoutItems(emptied, new Set([id])),
    [{ place, item: { ...included, children: like.children }, collections }],
    new Map([[item.id, text]]),
  );
  if ((await explained(committed, file, markdown, replaced, own, own)) === undefined) {
    return undefined;
  }
  // Where the file moved, the new document takes its new path, as the item's TargetFile does.
  const shown = structuredClone(item);
  if (field !== undefined) {
    const target = await newItemTargetFile(value, inOutput, item, model.documents.promises);
    setCustomValue(shown, field, target);
  }
  return {
    trash: id,
    document: { item: shown, place, collections, file: now, text },
    moves: like.children.map((child) => child.id),
  };
}

/**
 * The replace fix whole: the item moved to the Trash and the new document in its place, and the
 * places that the new documents beside or in the item take in it: beside or in the new document
 * instead, in order. Each names its document by its place in the change set, from `first`, that
 * of the file's first.
 */
export function anchored(
  replacing: Replacing,
  documents: readonly NewDocument[],
  first: number,
): ReplaceFix {
  const anchor = replacing.document.item.id;
  const places = documents
    .map(({ place }, at) => ({ place, document: first + at }))
    .filter(({ place }) => besideOf(place) === replacing.trash)
    .map(({ place, document }) => ({
      document,
      place: 'after' in place ? { after: anchor } : { under: anchor },
    }));
  return { ...replacing, places };
}
