/**
 * The edits that turn one version of a project into another, and how the library makes them.
 * Binder edits go in order, each on the binder as the last left it. A document's edits all name
 * that document as it was. Settings and styles come first, so the documents' edits find the
 * styles they name.
 */
import { emptyMetadata } from '../binder/binder-item.ts';
import type { BinderItem, ItemMetadata } from '../binder/binder-item.ts';
import { setItemMetadata } from '../binder/item-metadata.ts';
import { itemFace, movedAmong } from '../binder/binder-compare.ts';
import type { ProjectVersion } from '../binder/binder-compare.ts';
import { formatIn, listFormats } from '../compile/compile-format.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import { documentEdits } from './document-edits.ts';
import type { DocumentPart, DocumentText } from '../document/document.ts';
import { NotFoundError } from './edit-pieces.ts';
import { makeEach } from './editable.ts';
import { putItem, takeItem } from './binder-moves.ts';
import type { ProjectEdit, ProjectSettings } from './project-edit-types.ts';
import {
  ownCollection,
  PROJECT_SETTINGS,
  projectSettings,
  sharedStyles,
  styleFace,
} from '../compare/project-compare.ts';
import { ITEM_FIELDS, META_FIELDS } from '../compare/binder-merge.ts';
import { flatten, indexBinder } from '../project/project.ts';
import type { Project } from '../project/project.ts';
import { same } from '../rtf/rich-text.ts';
import type { ItemDocumentsChange, ProjectChanges } from '../project/save-types.ts';
import { heldSynopsis, synopsisStop } from '../project/synopsis-bytes.ts';
import { withRecordsOf } from '../project/project-targets.ts';
import { takesScrivenerColour } from '../project/scrivx.ts';
import type { Collection } from '../project/scrivx.ts';

const bare = (item: BinderItem): BinderItem => ({ ...item, children: [] });

/**
 * The binder edits, in order, that make `now` of a copy of `was`, with items set from the top. An item
 * that goes elsewhere, or that moves among its own neighbors, stays where it is until its own edit,
 * so those after it make no edit. Which items move is what `compareBinders` says of the two.
 */
function binderEdits(was: BinderItem[], now: BinderItem[]): ProjectEdit[] {
  const tree = structuredClone(was);
  /** The items that each parent held before, the binder's own top one included. */
  const before = new Map<string | undefined, string[]>([
    [undefined, was.map(({ id }) => id)],
    ...flatten(was).map(({ id, children }) => [id, children.map((c) => c.id)] as const),
  ]);
  const edits: ProjectEdit[] = [];
  const holder = (id: string) =>
    flatten(tree).find(({ children }) => children.some((c) => c.id === id));
  const arrange = (held: BinderItem[], wanted: BinderItem[], parent: string | undefined) => {
    const ids = wanted.map(({ id }) => id);
    const moved = movedAmong(before.get(parent) ?? [], ids);
    const stays = new Set(ids.filter((id) => !moved.has(id)));
    let index = 0;
    for (const child of wanted) {
      while (index < held.length && held[index]!.id !== child.id && !stays.has(held[index]!.id)) {
        index += 1;
      }
      if (held[index]?.id !== child.id) {
        const place = holder(child.id)?.children ?? tree;
        const at = place.findIndex(({ id }) => id === child.id);
        if (at >= 0) {
          // An item from before this place leaves a gap, which the others close.
          index -= place === held && at < index ? 1 : 0;
          held.splice(index, 0, ...place.splice(at, 1));
          edits.push({ kind: 'move-item', item: child.id, parent, index });
        } else {
          held.splice(index, 0, bare(child));
          edits.push({ kind: 'add-item', item: bare(child), parent, index });
        }
      }
      const placed = held[index]!;
      arrange(placed.children, child.children, child.id);
      // An item can go from here to a place under the one just placed.
      index = held.indexOf(placed) + 1;
    }
  };
  arrange(tree, now, undefined);
  const wanted = new Set(flatten(now).map(({ id }) => id));
  const prune = (items: BinderItem[]) => {
    for (const item of items) {
      if (wanted.has(item.id)) {
        prune(item.children);
      } else {
        edits.push({ kind: 'remove-item', item: item.id });
      }
    }
  };
  prune(tree);
  return edits;
}

function formatEdits(was: FoundFormat[], now: FoundFormat[]): ProjectEdit[] {
  const kept = new Set(now.map(({ name }) => name));
  const edits: ProjectEdit[] = was
    .filter(({ name }) => !kept.has(name))
    .map((format) => ({ kind: 'remove-format', format }));
  for (const format of now) {
    const old = was.find(({ name }) => name === format.name);
    if (!old || !same(old.model, format.model)) {
      edits.push({ kind: 'format', format });
    }
  }
  return edits;
}

/**
 * The edits that turn one version of a project into another. It reads the formats of both first,
 * then waits for the files of each item as it comes to it.
 */
export async function projectEdits(
  was: ProjectVersion,
  now: ProjectVersion,
): Promise<ProjectEdit[]> {
  const formats = formatEdits(await listFormats(was.project), await listFormats(now.project));
  const shared = sharedStyles(was.project, now.project);
  const edits: ProjectEdit[] = [];
  const settings = settingsChange(was.project, now.project);
  if (settings) {
    edits.push({ kind: 'settings', ...settings });
  }
  const faces = (project: Project) => project.styles.map((style) => styleFace(shared, style));
  if (!same(faces(was.project), faces(now.project))) {
    edits.push({ kind: 'styles', styles: now.project.styles });
  }
  const { compileSettings } = now.project;
  if (compileSettings && !same(was.project.compileSettings, compileSettings)) {
    edits.push({ kind: 'compile', settings: compileSettings });
  }
  edits.push(...formats);
  edits.push(...binderEdits(was.project.binder, now.project.binder));
  const { byId: items } = indexBinder(was.project.binder);
  for (const [id, item] of indexBinder(now.project.binder).byId) {
    const old = items.get(id);
    if (old && !same(itemFace(old), itemFace(item))) {
      edits.push({ kind: 'set-item', item: bare(item), was: bare(old) });
    }
    for (const part of ['content', 'notes'] as const) {
      const before = await was.documents.promises.text(id, part);
      const after = await now.documents.promises.text(id, part);
      // Two versions of one project can share a document that neither changed.
      const held = before === after ? [] : await documentEdits(shared, before, after);
      if (held.length > 0) {
        edits.push({ kind: 'document', item: id, part, edits: held });
      }
    }
    const synopsis = await heldSynopsis(now, id);
    if (!same(await heldSynopsis(was, id), synopsis)) {
      if (synopsis.notUtf8) {
        throw synopsisStop(synopsis.notUtf8.file);
      }
      edits.push({ kind: 'synopsis', item: id, text: synopsis.text });
    }
  }
  return edits;
}

/** The settings `now` changed from `was`, as each side holds them. None when nothing changed. */
function settingsChange(was: Project, now: Project) {
  const [from, to] = [settingsOf(was), settingsOf(now)];
  const [before, after] = [projectSettings(was), projectSettings(now)];
  const changed = PROJECT_SETTINGS.filter((key) => !same(before[key], after[key]));
  if (changed.length === 0) {
    return undefined;
  }
  const of = (held: ProjectSettings) => Object.fromEntries(changed.map((key) => [key, held[key]]));
  return { settings: of(to), was: of(from) };
}

function settingsOf(project: Project): ProjectSettings {
  const { collections, sectionTypes, labelSettings, statusSettings, customFields } = project;
  const { printSettings, keywords, projectBookmarks, templateFolderId } = project;
  const { bookmarksFolderId, autoComplete, externalSyncMap, targets } = project;
  return {
    collections,
    sectionTypes,
    labelSettings,
    statusSettings,
    customFields,
    targets,
    printSettings,
    ...(keywords ? { keywords } : {}),
    ...(projectBookmarks ? { projectBookmarks } : {}),
    ...(templateFolderId ? { templateFolderId } : {}),
    ...(bookmarksFolderId ? { bookmarksFolderId } : {}),
    ...(autoComplete ? { autoComplete } : {}),
    ...(externalSyncMap ? { externalSyncMap } : {}),
  };
}

/**
 * Sets on `target` each named field whose value differs between `from` and `to`. One that `to`
 * lacks goes.
 */
function setChanged<T extends object>(target: T, from: T, to: T, keys: readonly (keyof T)[]) {
  for (const key of keys) {
    if (same(from[key], to[key])) {
      continue;
    }
    if (to[key] === undefined) {
      delete target[key];
    } else {
      target[key] = structuredClone(to[key]);
    }
  }
}

/** Sets the writing target of an item where the change changed it. The selection stays. */
function setTarget(held: BinderItem, was: BinderItem, now: BinderItem) {
  const target = now.textSettings?.target;
  if (same(was.textSettings?.target, target)) {
    return;
  }
  const { target: _was, ...settings } = held.textSettings ?? { textSelection: [0, 0] };
  held.textSettings = { ...settings, ...(target && { target: structuredClone(target) }) };
}

/**
 * Sets the fields of an item that the change changed, each on its own, custom fields too, and
 * takes the change's stamp. Every other field stays as the item has it, such as its Include in
 * Compile when the change did not touch it.
 */
function setItemFields(project: Project, { item, was }: { item: BinderItem; was: BinderItem }) {
  const target = flatten(project.binder).find(({ id }) => id === item.id);
  if (!target) {
    throw new NotFoundError('item', `The binder has no item ${item.id}.`);
  }
  setChanged(target, was, item, ITEM_FIELDS);
  setTarget(target, was, item);
  const [from, to] = [was.metadata ?? emptyMetadata(), item.metadata ?? emptyMetadata()];
  const metadata: ItemMetadata = { ...emptyMetadata(), ...structuredClone(target.metadata) };
  setChanged(metadata, from, to, META_FIELDS);
  setChanged(
    metadata.custom,
    from.custom,
    to.custom,
    Object.keys({ ...from.custom, ...to.custom }),
  );
  setItemMetadata(target, metadata);
  target.modified = item.modified;
}

/**
 * The collections with those the change added, changed or removed, each on its own. The others
 * stay as the project has them, and so does the colour Scrivener gives a collection.
 */
function changedCollections(held: Collection[], was: Collection[], now: Collection[]) {
  const [from, to] = [
    new Map(was.map((each) => [each.id, each])),
    new Map(now.map((each) => [each.id, each])),
  ];
  const changes = (id: string) => !same(ownCollection(from.get(id)!), ownCollection(to.get(id)!));
  const kept = held.flatMap((collection) => {
    const { id } = collection;
    if (!from.has(id)) {
      return [collection];
    }
    const next = to.get(id);
    if (!next) {
      return [];
    }
    if (!changes(id)) {
      return [collection];
    }
    return [takesScrivenerColour(next) ? { ...next, color: collection.color } : next];
  });
  const added = now.filter(({ id }) => !from.has(id) && !held.some((each) => each.id === id));
  return [...kept, ...structuredClone(added)];
}

/** Sets the settings the change changed. A collection changes on its own. */
function setSettings(
  project: Project,
  { settings, was }: { settings: Partial<ProjectSettings>; was: Partial<ProjectSettings> },
) {
  for (const key of PROJECT_SETTINGS.filter((each) => each in settings)) {
    if (key === 'collections') {
      project.collections = changedCollections(
        project.collections,
        was.collections!,
        settings.collections!,
      );
    } else if (key === 'targets') {
      project.targets = withRecordsOf(project.targets, structuredClone(settings.targets!));
    } else if (settings[key] === undefined) {
      delete project[key];
    } else {
      Object.assign(project, { [key]: structuredClone(settings[key]) });
    }
  }
}

/**
 * The documents of an item as they stand with the edits made so far. Stops when the binder has no
 * item with the ID, as an edit of its fields does.
 */
function itemChange(project: Project, changes: Map<string, ItemDocumentsChange>, item: string) {
  if (!flatten(project.binder).some(({ id }) => id === item)) {
    throw new NotFoundError('item', `The binder has no item ${item}.`);
  }
  const held = changes.get(item) ?? {};
  changes.set(item, held);
  return held;
}

/** A document's place in the edits' documents, by its item and its part. */
const placeIn = ({ item, part }: { item: string; part: DocumentPart }) => `${part}/${item}`;

/**
 * A copy of each document that the edits change, with its edits made, one after another. Each finds
 * the project's styles as the edits before it leave them. It changes nothing but the copies.
 */
async function documentsEdited(
  { project, documents }: ProjectVersion,
  edits: readonly ProjectEdit[],
): Promise<Map<string, DocumentText>> {
  const copies = new Map<string, DocumentText>();
  for (const edit of edits) {
    if (edit.kind === 'document' && !copies.has(placeIn(edit))) {
      const document = await documents.promises.text(edit.item, edit.part);
      copies.set(placeIn(edit), structuredClone(document));
    }
  }
  let { styles } = project;
  for (const edit of edits) {
    if (edit.kind === 'styles') {
      ({ styles } = edit);
    } else if (edit.kind === 'document') {
      await makeEach({ files: project.files, styles }, copies.get(placeIn(edit))!, edit.edits);
    }
  }
  return copies;
}

/**
 * Makes edits on a version of a project: the binder and settings change in its model, and the
 * documents and formats to save come back, as `saveProject` takes them. It reads the documents that
 * the edits change, and the file of each picture that they add, and no other file. It makes the
 * documents' edits in copies before it changes anything, so a read that fails leaves the project as it
 * was. The copies come back, and the version's own documents never change.
 */
export async function applyProjectEdits(
  version: ProjectVersion,
  edits: readonly ProjectEdit[],
): Promise<ProjectChanges> {
  const edited = await documentsEdited(version, edits);
  const { project } = version;
  const held = new Map<string, ItemDocumentsChange>();
  const formats: FoundFormat[] = [];
  const removedFormats: FoundFormat[] = [];
  for (const edit of edits) {
    switch (edit.kind) {
      case 'add-item':
        putItem(project, structuredClone(edit.item), edit.parent, edit.index);
        break;
      case 'move-item':
        putItem(project, takeItem(project, edit.item), edit.parent, edit.index);
        break;
      case 'remove-item':
        takeItem(project, edit.item);
        break;
      case 'set-item':
        setItemFields(project, edit);
        break;
      case 'document':
        itemChange(project, held, edit.item)[edit.part] = edited.get(placeIn(edit))!;
        break;
      case 'synopsis':
        itemChange(project, held, edit.item).synopsis = edit.text;
        break;
      case 'settings':
        setSettings(project, edit);
        break;
      case 'styles':
        project.styles = edit.styles;
        break;
      case 'compile':
        project.compileSettings = edit.settings;
        break;
      case 'format':
        formats.push(formatIn(project, edit.format));
        break;
      default:
        removedFormats.push(formatIn(project, edit.format));
    }
  }
  return { documents: held, formats, removedFormats };
}
