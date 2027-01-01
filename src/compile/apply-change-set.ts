/**
 * The direct edit: the uncompile's change set made on the project now, as one save. Each item whose
 * text the edit overwrites first takes a snapshot of its text. Scrivener's Sync with External
 * Folder does so before the disk overwrites a binder item's text. A change that cannot map back,
 * and a tie, wait for the person's choice, so the edit leaves them as they are. It makes each tie,
 * and each section that went, whose fix the person picked.
 */
import { emptyMetadata } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { setItemMetadata } from '../binder/item-metadata.ts';
import { setCustomField } from '../binder/binder-edit.ts';
import { moveItem, trashOf } from '../binder/binder-place.ts';
import type { DocumentText } from '../document/document.ts';
import { editedTexts } from '../edit/editable.ts';
import type { EditingModel, ItemEdit } from '../edit/editable.ts';
import { findItem, indexBinder } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import type { ItemDocumentsChange } from '../project/save-types.ts';
import type { ChangeSet, ItemBack } from './change-set.ts';
import { withPlaced } from './document-places.ts';
import type { NewDocument } from './new-documents.ts';
import type { ReplaceFix } from './replaced-item.ts';
import { trashed } from './gone-sections.ts';
import { compileFile, heldSection } from './compile-settings.ts';
import { targetFileField } from './target-file.ts';

/**
 * The title of the snapshot that the direct edit takes of each item before it overwrites the item's
 * text. It follows the names of the snapshots that Scrivener takes before a sync, such as
 * "Pre-External File Sync Overwrite". So the Snapshots Manager's search for "Pre-" finds it too.
 */
export const UNCOMPILE_SNAPSHOT = 'Pre-Uncompile Overwrite';

/** The fix that the person picks for a tie: the item renamed, or replaced by a new document. */
export type TieFix = 'rename' | 'replace';

/**
 * Makes the uncompile's change set on the project now: each item's title, text, synopsis and notes
 * that map back, the rows of the project's metadata, each moved file's TargetFile, each new
 * document in its place, and the items of each gone file moved to the Trash, with their
 * subdocuments that stay out of it in their place. The items of each section that went take the fix
 * that the person picked: a move to the Trash in the same way, or Include in Compile off.
 * The binder changes in place. A change that cannot map back, and a new Markdown file stay out of
 * it: `ingestNewFiles` takes the new files in. A tie stays out of it, but where `fixes` names the
 * fix that the person picked for it. The rename fix renames the item, with its new text. The
 * replace fix puts the new document after the item, moves the item's subdocuments into it, and
 * moves the item to the Trash. Each new document beside or in the item goes beside or in the new
 * document instead.
 *
 * The change set's documents name the styles that the import gave them on the committed side. The
 * project takes each of those styles that it does not have, from the committed stylesheet.
 *
 * @param model - The project now, and its documents.
 * @param set - The change set, as `uncompile` gives it with `model` as the project now.
 * @param committed - The project as committed, as the uncompile read it, whose stylesheet holds the
 *   styles that the import added.
 * @param fixes - The fix that the person picked for each tie, by the tie's place in `ties`.
 * @returns Each item's documents to save. Each existing item with new text names a snapshot of its
 *   text, which the save takes first where it overwrites the text.
 * @throws {@link NotFoundError} When the change set moves items to the Trash, and the project has
 *   no Trash folder.
 */
export function applyChangeSet(
  model: EditingModel,
  set: ChangeSet,
  committed: Pick<Project, 'styles'>,
  fixes: ReadonlyMap<number, TieFix> = new Map(),
): Map<string, ItemDocumentsChange> {
  const { project } = model;
  const documents = new Map<string, ItemDocumentsChange>();
  const index = indexBinder(project.binder);
  const picked = [...fixes].map(([tie, fix]) => ({ tie: set.ties[tie]!, fix }));
  const replaces = picked.flatMap(({ tie, fix }) => (fix === 'replace' ? [tie.replace] : []));
  const renames = picked.flatMap(({ tie, fix }) => (fix === 'rename' ? [tie.rename] : []));
  for (const back of [...set.items, ...renames]) {
    documents.set(back.item, itemChange(findItem(index, back.item), back));
  }
  const { metadata } = compileFile(project).projectSettings;
  // Settings that leave the metadata out hold no rows, so there is nothing to write of none.
  if (set.metadata !== undefined && (metadata !== undefined || set.metadata.rows.length > 0)) {
    heldSection(metadata, 'MetaData', 'a change to ').mmd = set.metadata.rows;
  }
  // A file moved only in a compile to many files, so the project has its TargetFile field.
  const field = targetFileField(project)!;
  for (const { items } of set.moved) {
    for (const moved of items) {
      if ('targetFile' in moved) {
        setCustomField(project, findItem(index, moved.item), field, moved.targetFile);
      }
    }
  }
  const placed = [...replaces.map(({ document }) => document), ...placesIn(set, replaces)];
  const { binder, collections } = withPlaced(project, placed);
  Object.assign(project, { binder, collections });
  for (const { item, text } of placed) {
    documents.set(item.id, { content: text });
  }
  for (const replace of replaces) {
    movedInto(project, replace);
  }
  const gone = set.gone.flatMap((file) => (file.noMapBack ? [] : file.items));
  const went = set.sections.flatMap(({ fix, item }) => (fix === 'trash' ? [item] : []));
  excluded(
    project,
    new Set(set.sections.flatMap(({ fix, item }) => (fix === 'exclude' ? [item] : []))),
  );
  toTrash(project, new Set([...gone, ...went, ...replaces.map(({ trash }) => trash)]));
  addStyles(project, committed.styles, documents);
  return documents;
}

/**
 * The change set's new documents, each at the place that a picked replace fix gives it: beside or
 * in the new document that takes the place of the item it was beside or in.
 */
function placesIn(set: ChangeSet, replaces: readonly ReplaceFix[]): NewDocument[] {
  const moved = new Map(
    replaces.flatMap(({ places }) => places.map((each) => [each.document, each.place])),
  );
  return set.documents.map((document, at) => {
    const place = moved.get(at);
    return place === undefined ? document : { ...document, place };
  });
}

/** Moves the subdocuments of a replaced item into the new document in its place, in order. */
function movedInto(project: Project, { document, moves }: ReplaceFix): void {
  const index = indexBinder(project.binder);
  const parent = findItem(index, document.item.id);
  for (const id of moves) {
    moveItem(project, findItem(index, id), { parent });
  }
}

/**
 * The documents to save of a change set, with those of edits beside them, such as the edits of the
 * ingest of the new files: an edited item's text takes the place of its content. Each item keeps
 * the rest of its change.
 *
 * @param model - The project now, and its documents.
 * @param documents - The documents of the change set, as `applyChangeSet` gives them.
 * @param edits - The edits, as `ingestNewFiles` or `ingestMarkdown` gives them.
 * @returns The documents, with the edits made.
 */
export async function withEdits(
  model: EditingModel,
  documents: ReadonlyMap<string, ItemDocumentsChange>,
  edits: ItemEdit[],
): Promise<Map<string, ItemDocumentsChange>> {
  const changed = await editedTexts(model.project, model.documents.promises, edits);
  const merged = new Map(documents);
  for (const [id, { content }] of changed) {
    merged.set(id, { ...merged.get(id), content });
  }
  return merged;
}

/**
 * What an item's edit changes: its title in the binder, and its documents. New text names the
 * snapshot that the save takes first, where the save writes it over the item's text.
 */
function itemChange(item: BinderItem, { title, text, synopsis, notes }: ItemBack) {
  if (title !== undefined) {
    item.title = title.title;
  }
  return {
    ...(text === undefined ? {} : { content: text.document, snapshot: UNCOMPILE_SNAPSHOT }),
    ...(synopsis === undefined ? {} : { synopsis: synopsis.synopsis }),
    ...(notes === undefined ? {} : { notes: notes.document }),
  };
}

/** Turns Include in Compile off for the items. */
function excluded({ binder }: Project, ids: ReadonlySet<string>): void {
  const { byId } = indexBinder(binder);
  for (const id of ids) {
    const item = byId.get(id)!;
    setItemMetadata(item, { ...emptyMetadata(), ...item.metadata, includeInCompile: false });
  }
}

/**
 * Moves the items to the Trash. The subdocuments of each that are not among them stay out of it,
 * in its place, as `trashed` leaves them. In the Trash, each keeps the items among them that were
 * under it with none between, and the others go in last, in binder order.
 */
function toTrash(project: Project, ids: ReadonlySet<string>): void {
  if (ids.size === 0) {
    return;
  }
  const { binder } = trashed(project.binder, ids);
  const going: BinderItem[] = [];
  gather(project.binder, ids, going, undefined);
  trashOf({ binder }).children.push(...going);
  project.binder = binder;
}

/** Each item of `ids`, with those of them right under it, in the item above it or else in `top`. */
function gather(
  items: readonly BinderItem[],
  ids: ReadonlySet<string>,
  top: BinderItem[],
  above: BinderItem | undefined,
): void {
  for (const item of items) {
    if (ids.has(item.id)) {
      const copy = { ...item, children: [] };
      (above?.children ?? top).push(copy);
      gather(item.children, ids, top, copy);
    } else {
      gather(item.children, ids, top, undefined);
    }
  }
}

/** The documents that the edit saves, each with the text it holds. */
function documentsOf(documents: ReadonlyMap<string, ItemDocumentsChange>): DocumentText[] {
  return [...documents.values()].flatMap(({ content, notes }) =>
    [content, notes].filter((document) => document !== undefined),
  );
}

/** Adds to the project each style that the documents name and it lacks, from the committed side. */
function addStyles(
  project: Project,
  committed: Project['styles'],
  documents: ReadonlyMap<string, ItemDocumentsChange>,
): void {
  const named = new Set(documentsOf(documents).flatMap(({ styleIds }) => styleIds));
  const held = new Set(project.styles.map(({ id }) => id));
  project.styles.push(...committed.filter(({ id }) => named.has(id) && !held.has(id)));
}
