/** Typed edits on the binder. They change the project's model; `saveProject` writes it. */
import { z } from 'zod';
import { emptyMetadata } from './binder-item.ts';
import { setCustomValue, setItemMetadata } from './item-metadata.ts';
import type { BinderItem, ItemMetadata } from './binder-item.ts';
import { addItem, addTopItem } from './binder-place.ts';
import type { BinderPlace } from './binder-place.ts';
import type { DocumentReads, DocumentText, ProjectDocuments } from '../document/document.ts';
import { EditError, NotFoundError, readParagraphs } from '../edit/edit-pieces.ts';
import { editDocumentAsync } from '../edit/editable.ts';
import { paragraphEdits } from '../edit/paragraph-edits.ts';
import { retypedParagraphs } from '../edit/paragraph-retype.ts';
import type { ItemDocumentsChange, ProjectChanges } from '../project/save-types.ts';
import { giveDefaults } from '../project/project-lists.ts';
import { plainText } from '../compare/text-compare.ts';
import type { Project } from '../project/project.ts';

/**
 * The schema of what can change of an item. Left out stays. A label, status or section of `''`
 * clears it.
 */
export const itemChangeSchema = z.object({
  /** Its title. `''` leaves it untitled, to go by its synopsis or text. */
  title: z.string().optional(),
  /** A label's name, as the project's Label List holds it. */
  label: z.string().optional(),
  /** A status's name, as the project's Status List holds it. */
  status: z.string().optional(),
  /** A section type's name, as the project's Section Types hold it. */
  section: z.string().optional(),
  /**
   * A section type's ID, which tells apart two section types with one name. It takes the place of
   * `section`.
   */
  sectionId: z.string().optional(),
  /**
   * The section type that a folder's or file group's subdocuments take, by name, unless one sets
   * its own. `''` gives them the structure's again.
   */
  subdocumentSection: z.string().optional(),
  /** Whether the compile includes it. */
  include: z.boolean().optional(),
});

/** What can change of an item. See `itemChangeSchema`. */
export type ItemChange = z.infer<typeof itemChangeSchema>;

/** The ID a name has among a project's labels, statuses or section types. None stops. */
function idOf(kind: string, entries: { id: string; name: string }[], name: string): string {
  const found = entries.find((entry) => entry.name === name);
  if (!found) {
    throw new NotFoundError(kind, `The project has no ${kind} "${name}".`);
  }
  return found.id;
}

/** The ID of the section type that a change gives an item, `''` for none, or nothing for no change. */
function changedSection(
  { section, sectionId }: ItemChange,
  definitions: { id: string; name: string }[],
): string | undefined {
  if (sectionId === undefined) {
    return section ? idOf('section type', definitions, section) : section;
  }
  if (sectionId !== '' && !definitions.some(({ id }) => id === sectionId)) {
    throw new NotFoundError(
      'section type',
      `The project has no section type with the ID "${sectionId}".`,
    );
  }
  return sectionId;
}

/** An item's metadata with one ID set from its name, or cleared given `''`. */
function withId(
  metadata: ItemMetadata,
  key: 'labelId' | 'statusId',
  id: () => string,
  name: string | undefined,
): ItemMetadata {
  if (name === undefined) {
    return metadata;
  }
  const { [key]: _, ...rest } = metadata;
  return name === '' ? rest : { ...rest, [key]: id() };
}

/**
 * An item's metadata with the section type its subdocuments take set by name, or cleared given
 * `''`. Scrivener keeps that type in the ChildDefault of the item's SectionType. The item's own
 * type stays.
 */
function withChildDefault(
  metadata: ItemMetadata,
  name: string,
  definitions: { id: string; name: string }[],
): ItemMetadata {
  const childDefault = name === '' ? undefined : idOf('section type', definitions, name);
  if (metadata.sectionType?.childDefault === childDefault) {
    return metadata;
  }
  const { childDefault: _, ...own } = metadata.sectionType ?? { id: '' };
  const sectionType = childDefault === undefined ? own : { ...own, childDefault };
  return { ...metadata, sectionType };
}

/**
 * Changes an item's title and metadata by name, as the project's own lists hold them.
 *
 * @param project - The project, for its labels, statuses and section types.
 * @param item - The item to change.
 * @param change - What changes.
 * @throws {@link EditError} When a label, status or section type has no entry of that name.
 *
 * @example
 * ```ts
 * setItem(project, item, { label: 'Concept', status: '' });
 * ```
 */
export function setItem(
  project: Pick<Project, 'labelSettings' | 'statusSettings' | 'sectionTypes'>,
  item: BinderItem,
  change: ItemChange,
): void {
  const { title, label, status, subdocumentSection, include } = change;
  const { labels } = project.labelSettings;
  const { statuses } = project.statusSettings;
  const { definitions } = project.sectionTypes;
  // With no title of its own, an item goes by its synopsis or its text.
  if (title === '') {
    delete item.title;
  } else if (title !== undefined) {
    item.title = title;
  }
  let metadata: ItemMetadata = { ...emptyMetadata(), ...item.metadata };
  metadata = withId(metadata, 'labelId', () => idOf('label', labels, label!), label);
  metadata = withId(metadata, 'statusId', () => idOf('status', statuses, status!), status);
  const id = changedSection(change, definitions);
  if (id !== undefined) {
    // No section type of its own, and one of `''`, both follow the structure.
    if ((metadata.sectionType?.id ?? '') !== id) {
      metadata = { ...metadata, sectionType: { ...metadata.sectionType, id } };
    }
  }
  if (subdocumentSection !== undefined) {
    metadata = withChildDefault(metadata, subdocumentSection, definitions);
  }
  if (include !== undefined) {
    metadata = { ...metadata, includeInCompile: include };
  }
  setItemMetadata(item, metadata);
}

/** The schema of what can change of an item, its documents and custom fields as well. */
export const itemDetailsChangeSchema = itemChangeSchema.extend({
  /** Its synopsis, as plain text. */
  synopsis: z.string().optional(),
  /** Its notes, a paragraph to a line. */
  notes: z.string().optional(),
  /** Custom fields by ID. `''` clears one. */
  custom: z.record(z.string(), z.string()).optional(),
});

/** What can change of an item, its documents and custom fields. See `itemDetailsChangeSchema`. */
export type ItemDetailsChange = z.infer<typeof itemDetailsChangeSchema>;

/**
 * Changes an item, and gives back what to save of its documents. New notes change the notes as they
 * are, so it reads them first. The item changes once every read ends, so a read that fails leaves
 * it as it was.
 *
 * @param project - The project the item is in.
 * @param documents - The project's documents as promises, for the item's notes. The edit changes
 *   the notes where they stand.
 * @param item - The item to change.
 * @param change - What changes.
 * @returns The item's synopsis and notes to save, as `saveProject` takes them.
 * @throws {@link EditError} When a name or custom field is not the project's.
 * @throws Error What stopped a read of a file.
 */
export async function changeItem(
  project: Project,
  documents: Pick<DocumentReads, 'text'>,
  item: BinderItem,
  { synopsis, notes, custom, ...change }: ItemDetailsChange,
): Promise<ItemDocumentsChange> {
  const changed = await documentsChanged(project, documents, item, { synopsis, notes });
  setItem(project, item, change);
  for (const [field, value] of Object.entries(custom ?? {})) {
    setCustomField(project, item, field, value === '' ? undefined : value);
  }
  return changed;
}

/** What to save of an item's documents, from its new synopsis and notes. */
async function documentsChanged(
  project: Project,
  documents: Pick<DocumentReads, 'text'>,
  item: BinderItem,
  { synopsis, notes }: Pick<ItemDetailsChange, 'synopsis' | 'notes'>,
): Promise<ItemDocumentsChange> {
  return {
    ...(synopsis === undefined ? {} : { synopsis }),
    ...(notes === undefined ? {} : { notes: await replaceNotes(project, documents, item, notes) }),
  };
}

/**
 * An item's notes as plain text, a paragraph to a line.
 *
 * @param project - The project the item is in.
 * @param documents - The project's documents, as promises.
 * @param id - The item's ID.
 * @returns Its notes, `''` when it has none.
 */
export async function readNotesAsync(
  project: Project,
  documents: Pick<DocumentReads, 'text'>,
  id: string,
): Promise<string> {
  return readParagraphs(project, await documents.text(id, 'notes'))
    .map(({ text }) => plainText(text))
    .join('\n');
}

/**
 * An item's notes changed to new text, a paragraph to a line, to save as its `notes`. They are
 * rich text: the library edits only what the lines change, so the rest keeps its formatting. The
 * notes change once every read ends.
 *
 * @param project - The project the item is in.
 * @param documents - The project's documents as promises. The edit changes the notes where they
 *   stand.
 * @param item - The item whose notes change.
 * @param text - The new notes, a paragraph to a line. `''` empties them.
 * @returns The changed notes.
 * @throws Error What stopped a read of a file.
 */
export async function replaceNotes(
  project: Pick<Project, 'binder' | 'dir' | 'styles' | 'files'>,
  documents: Pick<DocumentReads, 'text'>,
  item: BinderItem,
  text: string,
): Promise<DocumentText> {
  const notes = await documents.text(item.id, 'notes');
  const before = readParagraphs(project, notes);
  const after = retypedParagraphs(before, text === '' ? [] : text.split('\n'));
  const edits = paragraphEdits(item.id, before, after).map(({ edit }) => edit);
  await editDocumentAsync(project, documents, item.id, notes, edits);
  return notes;
}

/**
 * Sets a custom metadata field the project has, or clears it given nothing.
 *
 * @param project - The project, for its custom fields.
 * @param item - The item to change.
 * @param field - The field's ID.
 * @param value - Its value, as the item's metadata stores it. `undefined` clears it.
 * @throws {@link EditError} When the project has no field of that ID.
 */
export function setCustomField(
  { customFields }: Pick<Project, 'customFields'>,
  item: BinderItem,
  field: string,
  value: string | undefined,
): void {
  if (!customFields.some(({ id }) => id === field)) {
    throw new EditError('That custom field is no longer in the project.');
  }
  setCustomValue(item, field, value);
}

/**
 * A place under an item: at an index among its children, or last with no index.
 *
 * @param parent - The item it is under.
 * @param index - Its place among the parent's children, from 0.
 * @returns The place.
 */
export const binderPlace = (parent: BinderItem, index?: number): BinderPlace =>
  index === undefined ? { parent } : { parent, index };

/** The schema of a new item: a text or folder, its title, and its place under its parent. */
export const newItemSchema = z.object({
  /** `Text` or `Folder`. */
  type: z.literal(['Text', 'Folder']),
  /** Its title. None if left out. */
  title: z.string().optional(),
  /** Last if left out. At the top of the binder, always first. */
  index: z.number().optional(),
});

/** A new item: a text or folder, its title, and its place. See `newItemSchema`. */
export type NewItem = z.infer<typeof newItemSchema>;

/**
 * Adds a text or folder under an item, or at the top of the binder, with the label and
 * status the project starts items with, and gives it back.
 *
 * @param project - The project it goes in.
 * @param parent - The item it goes under, or `top` for the top of the binder, above the Draft.
 * @param item - What it is, and where among its parent's children.
 * @returns The new item.
 * @throws {@link EditError} When the index is past the end of the parent's children.
 *
 * @example
 * ```ts
 * const scene = addBinderItem(project, chapter, { type: 'Text', title: 'Scene' });
 * await saveProject(project);
 * ```
 */
export function addBinderItem(
  project: Project,
  parent: BinderItem | 'top',
  { type, title, index }: NewItem,
): BinderItem {
  const item =
    parent === 'top'
      ? addTopItem(project, type, title ?? '')
      : addItem(project, type, title, binderPlace(parent, index));
  giveDefaults(project, item);
  return item;
}

/**
 * The schema of what `setItemDetails` changes: what it leaves out stays, and a field left with no
 * value clears.
 */
export const itemDetailsSchema = itemDetailsChangeSchema.extend({
  /** One custom field to set or clear. */
  field: z
    .object({
      /** The custom field's ID. */
      id: z.string(),
      /** Its new value. None clears it. */
      value: z.string().optional(),
    })
    .optional(),
});

/** What `setItemDetails` changes. See `itemDetailsSchema`. */
export type ItemDetails = z.infer<typeof itemDetailsSchema>;

/**
 * Changes an item, its documents and one custom field, and gives back what to save.
 *
 * @param model - The project, and its documents as promises. The item changes once every read ends.
 * @param item - The item to change.
 * @param details - What changes.
 * @returns The changes to pass to `saveProject`.
 * @throws {@link EditError} When a name or custom field is not the project's.
 * @throws Error What stopped a read of a file.
 */
export async function setItemDetails(
  { project, documents }: { project: Project; documents: ProjectDocuments },
  item: BinderItem,
  { field, title, label, status, section, include, synopsis, notes }: ItemDetails,
): Promise<ProjectChanges> {
  const changed = await documentsChanged(project, documents.promises, item, { synopsis, notes });
  if (field !== undefined) {
    setCustomField(project, item, field.id, field.value);
  }
  setItem(project, item, { title, label, status, section, include });
  return { documents: new Map([[item.id, changed]]) };
}
