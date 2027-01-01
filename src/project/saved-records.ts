/**
 * Scrivener's own records of a save: its checksums of the documents' files, and its search index,
 * each with the changes the save makes, and the entries that changed.
 */
import * as path from 'pathe';
import { itemFolder } from './item-folders.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentText } from '../document/document.ts';
import { findItem, flatten, indexBinder } from './project.ts';
import type { Project } from './project.ts';
import {
  CHECKSUMS,
  readChecksums,
  SEARCH_INDEX,
  readIndexToSave,
  writeSavedIndex,
  updateChecksums,
  withKept,
} from './search-index.ts';
import type { RecordChanges, SearchEntry } from './search-index.ts';
import { repairedFiles, savedChecksums } from './document-checksums.ts';
import type { ChecksumRepairs, SavedBytes } from './document-checksums.ts';
import { latin1Text } from './files.ts';
import { commentsAsIndexed, linkedImages, textAsIndexed } from './indexed-text.ts';
import { linkedImageAt } from './linked-image-there.ts';
import type { LinkedFrom } from './linked-image-there.ts';
import type { ReadAhead } from './read-ahead.ts';
import { bytesOf } from './save-content.ts';
import type { ItemDocumentsChange, ProjectChanges, SavedFile } from './save-types.ts';

/** Where a project keeps its checksums. */
const checksumsFile = ({ dir }: Pick<Project, 'dir'>) => path.join(dir, CHECKSUMS);

/** Where a project keeps its search index. */
const indexFile = ({ dir }: Pick<Project, 'dir'>) => path.join(dir, SEARCH_INDEX);

/** Whether a change to an item gives one of its documents, or all that a copy has of them. */
const givesDocument = ({ content, notes, synopsis, placed }: ItemDocumentsChange) =>
  placed === true || content !== undefined || notes !== undefined || synopsis !== undefined;

/** The changes that give a document of an item, which Scrivener's records can then take. */
const documentsGiven = ({ documents }: ProjectChanges): ItemDocumentsChange[] =>
  [...(documents?.values() ?? [])].filter(givesDocument);

/**
 * The records that a save can change, there or not, which it compares first: the checksums for a
 * document, for an item that it takes out or for a repair, and the search index for a document, an
 * item that it takes out or a title. A save that has none of those reads neither.
 */
export function recordsCompared(
  project: Project,
  saved: BinderItem[],
  changes: ProjectChanges,
  { takenOut, repair }: ChecksumRepairs,
): string[] {
  const given = documentsGiven(changes).length > 0;
  const sums = given || repair || takenOut.length > 0;
  const index = given || takenOut.length > 0 || titleChanges(project, saved).length > 0;
  return [...(sums ? [checksumsFile(project)] : []), ...(index ? [indexFile(project)] : [])];
}

/** The document files that a save's repair of the checksums compares, there or not. */
export function repairsCompared(
  project: Project,
  { repair }: ChecksumRepairs,
  read: ReadAhead['files'],
): string[] {
  const held = repair ? read.get(checksumsFile(project)) : undefined;
  return held ? repairedFiles(project, readChecksums(latin1Text(held))) : [];
}

/** The path of each image that the documents given link to, which their index entries tell of. */
export const imagesLinked = (project: Project, changes: ProjectChanges): string[] =>
  documentsGiven(changes)
    .flatMap(({ content, notes }) => [content, notes, ...(content?.comments ?? []).map(textOf)])
    .flatMap((document) => (document ? [...linkedImages(document)] : []))
    .map((linked) => linkedImageAt({ project, imageSource: changes.imageSource }, linked));

/** A comment's text. */
const textOf = ({ text }: DocumentText['comments'][number]) => text;

/**
 * The checksums with the changed documents' files as they will be, and without the lines of the
 * items the save takes out. Only with `repairs.repair`, as a merge sets `repairChecksums`, does
 * each other stale line of an item the binder has change too. Every other line stays as Scrivener
 * wrote it, even one that does not read as a checksum.
 */
function addChecksums(
  project: Project,
  files: Map<string, SavedFile>,
  repairs: ChecksumRepairs,
  { files: read }: ReadAhead,
): RecordChanges['checksums'] {
  const file = checksumsFile(project);
  const bytes = read.has(file) ? read.get(file) : undefined;
  if (!bytes) {
    return new Map();
  }
  const current = latin1Text(bytes);
  const left = (each: string): SavedBytes => {
    const saving = files.get(each);
    if (!saving) {
      return 'kept';
    }
    if (saving.content === undefined) {
      return undefined;
    }
    // A file that stays as it is can hold bytes that its text lacks.
    return saving.content === saving.current ? read.get(each) : bytesOf(each, saving.content);
  };
  const sums = savedChecksums(project, readChecksums(current), left, repairs, (each) =>
    read.get(each),
  );
  files.set(file, { content: updateChecksums(current, sums), current });
  return sums;
}

/**
 * An item's index entry with what changed in it. It takes its comments from the text only when
 * `commented`, so that an entry keeps what Scrivener wrote of comments that did not change. It
 * also keeps what Scrivener wrote in it that the model does not read.
 */
function indexEntry(
  { id, title }: BinderItem,
  { content, notes, synopsis }: ItemDocumentsChange,
  commented: boolean,
  entry: SearchEntry | undefined,
  isLinkThere: (linked: string) => boolean,
): SearchEntry {
  const text = content ? textAsIndexed(content, isLinkThere) : entry?.text;
  const notesText = notes ? textAsIndexed(notes, isLinkThere) : entry?.notes;
  const held = synopsis ?? entry?.synopsis;
  const said = content && commentsAsIndexed(content, isLinkThere);
  const comments = commented ? said || undefined : entry?.comments;
  const changed = {
    id,
    ...(title === undefined ? {} : { title }),
    ...(held ? { synopsis: held } : {}),
    ...(text ? { text } : {}),
    ...(notesText ? { notes: notesText } : {}),
    ...(comments === undefined ? {} : { comments }),
  };
  return withKept(changed, entry);
}

/** Each item whose title is not the one the project file holds, and whether the item is new. */
function titleChanges(project: Project, saved: BinderItem[]): { id: string; isNew: boolean }[] {
  const titles = new Map(flatten(saved).map(({ id, title }) => [id, title]));
  return flatten(project.binder)
    .filter(({ id, title }) => titles.get(id) !== title)
    .map(({ id }) => ({ id, isNew: !titles.has(id) }));
}

/**
 * The IDs of the items whose title the index should have anew: a new one with a title, or a
 * renamed one among the `indexed`. Scrivener indexes no Draft, Research or Trash folder, so a
 * renamed one gets no entry.
 */
const retitled = (project: Project, saved: BinderItem[], indexed: Set<string>): string[] =>
  titleChanges(project, saved)
    .filter(({ id, isNew }) => isNew || indexed.has(id))
    .map(({ id }) => id);

/** The fields of an index entry. */
const ENTRY_FIELDS = ['id', 'title', 'synopsis', 'text', 'notes', 'comments'] as const;

const sameEntry = (one: SearchEntry, other: SearchEntry | undefined) =>
  ENTRY_FIELDS.every((field) => one[field] === other?.[field]);

/**
 * The search index with the changed documents and titles as they will be, without the items that
 * leave the binder, and the entries changed.
 */
function addSearchIndex(
  from: LinkedFrom & { project: Project },
  saved: BinderItem[],
  documents: Map<string, ItemDocumentsChange>,
  files: Map<string, SavedFile>,
  read: ReadAhead,
): RecordChanges['index'] {
  const { project } = from;
  const file = indexFile(project);
  const set = new Map<string, SearchEntry | undefined>();
  const bytes = read.files.has(file) ? read.files.get(file) : undefined;
  if (!bytes) {
    return set;
  }
  // An index that does not read is Scrivener's to rebuild, so a save leaves it as it is.
  const reading = readIndexToSave(bytes);
  if ('unread' in reading) {
    return set;
  }
  // The index as Scrivener wrote it, before the changes go in.
  const { index, text: current } = reading;
  const binder = indexBinder(project.binder);
  const indexed = new Set(index.documents.map(({ id }) => id));
  for (const { id } of flatten(saved)) {
    if (!binder.byId.has(id) && indexed.has(id)) {
      set.set(id, undefined);
    }
  }
  const changes = new Map<string, ItemDocumentsChange>([
    ...retitled(project, saved, indexed).map((id): [string, ItemDocumentsChange] => [id, {}]),
    ...documents,
  ]);
  const isLinkThere = (linked: string) => read.images.get(linkedImageAt(from, linked));
  for (const [id, change] of changes) {
    const there = index.documents.find((each) => each.id === id);
    // An entry of an item that had the ID before tells nothing of a copy.
    const was = change.placed ? undefined : there;
    const commented = files.has(path.join(itemFolder(project.dir, id), 'content.comments'));
    const entry = indexEntry(findItem(binder, id), change, commented, was, isLinkThere);
    if (!sameEntry(entry, there)) {
      set.set(id, entry);
    }
  }
  files.set(file, { content: writeSavedIndex(current, index, set), current });
  return set;
}

/**
 * Scrivener's own records of the changed documents, and of the items whose titles changed, and the
 * entries of them that changed. It compares each record that `read` holds, and changes no other.
 */
export function addRecords(
  from: LinkedFrom & { project: Project },
  saved: BinderItem[],
  documents: Map<string, ItemDocumentsChange>,
  files: Map<string, SavedFile>,
  repairs: ChecksumRepairs,
  read: ReadAhead,
): RecordChanges {
  return {
    checksums: addChecksums(from.project, files, repairs, read),
    index: addSearchIndex(from, saved, documents, files, read),
  };
}
