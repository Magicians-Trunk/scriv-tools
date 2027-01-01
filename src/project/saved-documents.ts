/**
 * The documents of a save: each item's text, notes and synopsis as the save writes them, and what it
 * changes of the item's snapshots.
 */
import * as path from 'pathe';
import { keepsText } from '../binder/binder-item.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import {
  DOCUMENT_FILES,
  DOCUMENT_PARTS,
  documentRichText,
  documentRtf,
  commentsAsWritten,
  commentsXml,
  withFont,
  writeComments,
  writtenRtf,
} from '../document/document.ts';
import type { DocumentPart, DocumentText } from '../document/document.ts';
import { withUsedStyles } from '../edit/used-styles.ts';
import type { FontOf } from '../rtf/text-font.ts';
import { dateStamp } from '../xml/dates.ts';
import { documentFile, itemFolder } from './item-folders.ts';
import { findItem, indexBinder } from './project.ts';
import type { Project } from './project.ts';
import type { ReadAhead } from './read-ahead.ts';
import { contentIn, onDiskAsync, refuseOverNotUtf8 } from './save-content.ts';
import type { FileContent } from './save-content.ts';
import type { ItemDocumentsChange, ProjectChanges, SavedFile } from './save-types.ts';
import { snapshotTextFiles } from './snapshot-text.ts';
import type { SnapshotText } from './snapshot-text.ts';
import { takenSnapshotFiles } from './snapshots.ts';
import { readsAsSource } from '../rtf/rich-text-rewrite.ts';
import { NO_WAY_PAST, refuseUnknown, UnsupportedError } from './unsupported.ts';

/** The file that holds an item's synopsis. */
const SYNOPSIS = 'synopsis.txt';

/**
 * A document as a save writes it. Where a change rewrites its text, it lists only the styles that
 * its text uses. One whose text reads as its file holds it keeps the list as Scrivener wrote it,
 * which can name a style that the text no longer uses. A text that its file does not hold as it is
 * takes the font that `fontOf` gives, where it has none. A document with no RTF has no file, so it
 * takes none.
 */
function asSaved(
  document: DocumentText,
  held: FileContent,
  fontOf: FontOf,
): { document: DocumentText; rtf: string } {
  // An edit of the text that the file holds gets its font in its one rewrite.
  const isEdit =
    document.source === held && !readsAsSource(document.source, documentRichText(document));
  const rtf = isEdit ? undefined : documentRtf(document);
  const isHeld = rtf === '' || (rtf !== undefined && rtf === held);
  const inFont = isHeld ? document : withFont(document, fontOf);
  if (inFont === document && rtf === document.source) {
    return { document, rtf };
  }
  const pruned = withUsedStyles(inFont);
  return { document: pruned, rtf: documentRtf(pruned) };
}

/**
 * A document's files as they hold it: its RTF, its style IDs and its comments, by path. Each is
 * `undefined` when the document has none, so its file goes.
 *
 * @param folder - The item's folder.
 * @param part - Which of the item's documents it is.
 * @param document - The document.
 * @param rtf - Its RTF, when the caller has it already.
 * @returns Each file's content, by its path: the RTF's, then the style IDs', then the comments'.
 * @throws {@link UnsupportedError} When the read of its comments file found anything that the
 *   library does not know.
 */
export function documentContents(
  folder: string,
  part: DocumentPart,
  document: DocumentText,
  rtf = writtenRtf(document),
): Map<string, FileContent> {
  const comments = document.comments.length > 0 ? writeComments(document) : undefined;
  return contentsWith(folder, part, document, rtf, comments);
}

/** A document's files, with the comments file's content as given. */
function contentsWith(
  folder: string,
  part: DocumentPart,
  document: DocumentText,
  rtf: string,
  comments: string | undefined,
): Map<string, FileContent> {
  const file = (extension: string) => path.join(folder, documentFile(part, extension));
  const styles = document.styleIds.length > 0 ? document.styleIds.join(',') : undefined;
  return new Map<string, FileContent>([
    [file('rtf'), rtf === '' ? undefined : rtf],
    [file('styles'), styles],
    [file('comments'), comments],
  ]);
}

/** What a save compares a project's documents with, and what it gives the ones with no font. */
interface SavedFrom {
  project: Project;
  read: ReadAhead['files'];
  /** Gives the font of a text that has none. */
  fontOf: FontOf;
}

/**
 * A document's files, as a save writes them (`asSaved`). The save refuses its comments file only
 * where it changes.
 */
function documentFiles(
  { read, fontOf }: SavedFrom,
  folder: string,
  part: DocumentPart,
  edited: DocumentText,
) {
  const file = path.join(folder, documentFile(part, 'rtf'));
  const { document, rtf } = asSaved(edited, contentIn(file, read.get(file)), fontOf);
  const comments = document.comments.length > 0 ? commentsXml(document) : undefined;
  return contentsWith(folder, part, document, rtf, comments);
}

/**
 * The files of an item's documents that a change writes, by the part they hold. An emptied
 * synopsis is `undefined`, so the save removes its file.
 */
function changedParts(from: SavedFrom, folder: string, change: ItemDocumentsChange) {
  const parts = new Map<keyof ItemDocumentsChange, Map<string, FileContent>>();
  for (const part of DOCUMENT_PARTS) {
    const document = change[part];
    if (document) {
      parts.set(part, documentFiles(from, folder, part, document));
    }
  }
  if (change.synopsis !== undefined) {
    parts.set('synopsis', new Map([[path.join(folder, SYNOPSIS), change.synopsis || undefined]]));
  }
  return parts;
}

/**
 * A document's file as a save compares it. A comments file is as its model writes it, so that a
 * value that reads alike is no change.
 */
const currentContent = (file: string, bytes: Uint8Array | undefined) =>
  path.extname(file) === '.comments' ? commentsAsWritten(file, bytes) : contentIn(file, bytes);

/** Refuses a changed comments file whose read found what the library does not know. */
function refuseChangedComments(
  folder: string,
  change: ItemDocumentsChange,
  changed: [string, FileContent][],
): void {
  for (const part of DOCUMENT_PARTS) {
    const comments = path.join(folder, documentFile(part, 'comments'));
    const document = change[part];
    if (document && changed.some(([file]) => file === comments)) {
      refuseUnknown('the comments file', document.unsupported);
    }
  }
}

/**
 * The files that the changes to the documents can write, there or not, which the save compares
 * first. An item that the binder does not have gives none.
 */
export function documentFilesCompared(
  { dir, binder }: Pick<Project, 'dir' | 'binder'>,
  { documents = new Map() }: ProjectChanges,
): string[] {
  const { byId } = indexBinder(binder);
  return [...documents]
    .filter(([id]) => byId.has(id))
    .flatMap(([id, change]) => {
      const parts = DOCUMENT_PARTS.filter((part) => change[part]);
      const names = parts.flatMap((part) =>
        DOCUMENT_FILES.map((extension) => documentFile(part, extension)),
      );
      return [...names, ...(change.synopsis === undefined ? [] : [SYNOPSIS])].map((name) =>
        path.join(itemFolder(dir, id), name),
      );
    });
}

/** Refuses text for an item whose type keeps a file of its own, such as a PDF or an image. */
function refuseOwnFileText(item: BinderItem): void {
  if (!keepsText(item.type)) {
    throw new UnsupportedError(
      `text in a ${item.type} item, which keeps a file of its own`,
      NO_WAY_PAST,
    );
  }
}

/**
 * Adds each file of a copy's documents that the project's files hold already, as no change of the
 * file, so that the checksums take a line for each one there, and lose the line of each one that is
 * not.
 */
function addPlaced(
  folder: string,
  parts: ReturnType<typeof changedParts>,
  files: Map<string, SavedFile>,
): void {
  const given = new Map([...parts.values()].flatMap((part) => [...part]));
  const names = [
    ...DOCUMENT_PARTS.flatMap((part) =>
      DOCUMENT_FILES.map((extension) => documentFile(part, extension)),
    ),
    SYNOPSIS,
  ];
  for (const file of names.map((name) => path.join(folder, name))) {
    if (!files.has(file)) {
      const content = given.get(file);
      files.set(file, { content, current: content });
    }
  }
}

/** What a save changes of an item's snapshots, whose files it reads after it takes the model. */
export interface SnapshotChange {
  id: string;
  /** The texts to write in its snapshots. */
  texts: readonly SnapshotText[];
  /** The title of a snapshot to take of its text. None to take none. */
  title: string | undefined;
}

/** What `addDocuments` finds in the changes, besides the files it adds. */
interface DocumentChanges {
  /** What of each item's documents changes a file. */
  recorded: Map<string, ItemDocumentsChange>;
  snapshots: SnapshotChange[];
}

/**
 * Adds the files of each item's documents that the changes change, and the item's new stamp. Gives
 * what of each item's documents changes a file, and what changes of its snapshots. It compares each
 * file as `read` holds it.
 */
export function addDocuments(
  from: SavedFrom,
  changes: ProjectChanges,
  now: Date,
  files: Map<string, SavedFile>,
  itemStamps: Map<BinderItem, string>,
): DocumentChanges {
  const { project, read } = from;
  const index = indexBinder(project.binder);
  // Scrivener's records take only the parts that change a file, and keep what it wrote of the rest.
  const recorded = new Map<string, ItemDocumentsChange>();
  const snapshots: SnapshotChange[] = [];
  for (const [id, change] of changes.documents ?? []) {
    const item = findItem(index, id);
    const parts = changedParts(from, itemFolder(project.dir, id), change);
    const current = new Map(
      [...parts.values()].flatMap((part) =>
        [...part.keys()].map((file) => [file, currentContent(file, read.get(file))]),
      ),
    );
    const differs = ([file, content]: [string, FileContent]) => current.get(file) !== content;
    const changed = [...parts.values()].flatMap((part) => [...part].filter(differs));
    for (const [file] of changed) {
      refuseOverNotUtf8(file, read.get(file));
    }
    refuseChangedComments(itemFolder(project.dir, id), change, changed);
    if (changed.length > 0 && !changes.keepStamps) {
      itemStamps.set(item, dateStamp(now, project.newFrom?.offset));
    }
    for (const [file, content] of changed) {
      files.set(file, { content, current: current.get(file) });
    }
    if (change.placed) {
      addPlaced(itemFolder(project.dir, id), parts, files);
    }
    const touches = (part: keyof ItemDocumentsChange) => [...parts.get(part)!].some(differs);
    // The new text, where it differs from the item's text: only then does the save write it.
    const text = change.content && touches('content') ? change.content : undefined;
    if (text) {
      refuseOwnFileText(item);
    }
    const texts = [...(change.snapshots ?? [])];
    const title = text && change.snapshot;
    if (texts.length > 0 || title !== undefined) {
      snapshots.push({ id, texts, title });
    }
    recorded.set(
      id,
      change.placed
        ? change
        : {
            ...(text ? { content: text } : {}),
            ...(change.notes && touches('notes') ? { notes: change.notes } : {}),
            ...(change.synopsis !== undefined && touches('synopsis')
              ? { synopsis: change.synopsis }
              : {}),
          },
    );
  }
  return { recorded, snapshots };
}

/** The files that a save changes for its items' snapshots, read from the project's files. */
export async function snapshotChanges(
  { dir, files, newFrom }: Pick<Project, 'dir' | 'files' | 'newFrom'>,
  snapshots: readonly SnapshotChange[],
  now: Date,
): Promise<[string, SavedFile][]> {
  const reads = files.promises;
  const changed: [string, SavedFile][] = [];
  for (const { id, texts, title } of snapshots) {
    changed.push(...(await snapshotTextFiles({ dir, files }, id, texts)));
    const taken =
      title === undefined
        ? undefined
        : await takenSnapshotFiles(dir, id, title, now, reads, newFrom?.offset);
    for (const [file, content] of taken ?? []) {
      changed.push([file, { content, current: await onDiskAsync(reads, file) }]);
    }
  }
  return changed;
}
