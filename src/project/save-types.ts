/** The types of a save: what it takes, and what it gives. */
import type { LooksOutside } from './linked-image-there.ts';
import type { DocumentText } from '../document/document.ts';
import type { ImageSource } from '../document/image-source.ts';
import type { SnapshotText } from './snapshot-text.ts';
import type { FoundFormat } from '../compile/compile-format.ts';
import type { RecordChanges } from './search-index.ts';
import type { FileContent } from './save-content.ts';

/** An item's documents as the save is to write them. A part left out stays as it is on disk. */
export interface ItemDocumentsChange {
  /** The item's text. */
  content?: DocumentText;
  /** The item's notes. */
  notes?: DocumentText;
  /** The item's synopsis; `''` removes its `synopsis.txt`. */
  synopsis?: string;
  /**
   * Some of its snapshots, each with its entry in Scrivener's index of them. Their change stamps
   * neither the item nor its search index record, as a snapshot is a version apart from the text.
   */
  snapshots?: SnapshotText[];
  /**
   * The title of a new snapshot of the item's text as its files hold it before the save. The save
   * adds it with its other files, as Take Snapshot with Title adds one. The save takes it only
   * where it writes new text over the item's text. Scrivener too takes its snapshot before a sync
   * only where the sync overwrites the text. An item with no text takes none, as a snapshot keeps
   * only an item's text.
   */
  snapshot?: string;
  /**
   * Whether the project's files in memory hold these documents already, as `pasteItems` writes a
   * copy's. Scrivener's records then take each of them, and keep nothing of an item that had the ID
   * before.
   */
  placed?: true;
}

/** What to save besides the project itself: changed documents by binder ID, and formats. */
export interface ProjectChanges {
  /** Each item's documents to save, by its binder ID. */
  documents?: Map<string, ItemDocumentsChange>;
  /**
   * The project's own compile formats, each saved to its file: the one it came from, or the
   * one a new name gave it, which leaves none under the old name.
   */
  formats?: FoundFormat[];
  /** Formats to delete from the project, with their files. */
  removedFormats?: FoundFormat[];
  /** The time of the changes, which the save stamps on the changed items and the project. */
  now?: Date;
  /**
   * Whether the save first removes the files that writes cut short left beside the project. Without
   * it, a save that finds one stops, and changes nothing.
   */
  removeLeftovers?: boolean;
  /**
   * Where the images are that the text links to, for a project whose folder in memory is not its real
   * place. Scrivener's search index names a linked image that is not there. The project's own files
   * and its file system by default.
   */
  imageSource?: ImageSource | undefined;
  /**
   * Looks for the linked images outside the project's folder, at most once in the save. A look at a
   * share that stopped answering then can't keep the save's process alive. By default, the project's
   * file system looks.
   */
  looksOutside?: LooksOutside | undefined;
  /**
   * Whether the save puts each stale `docs.checksum` line of an item the binder has right, as a
   * merge does: a merge can leave a line that no longer matches its file.
   */
  repairChecksums?: boolean;
  /**
   * Keeps the stamps the project has: the save stamps no item and not the project. A merge sets
   * its own, as each side gave them, and new ones only where it merged both.
   */
  keepStamps?: boolean;
  /**
   * Runs in the project's turn, right before the first write, so no other save comes between it and
   * the write. Where it rejects, the save writes nothing.
   */
  beforeWrite?: () => Promise<void>;
}

/** What a save did: the files it wrote or removed, and what the caller should know. */
export interface SaveResult {
  /** The path of each file written. */
  written: string[];
  /** The path of each file removed. */
  removed: string[];
  /** What the caller should tell the person, such as that Scrivener may have the project open. */
  warnings: string[];
  /**
   * The entries of Scrivener's records this save changed: none for a record the project does not
   * have, or a search index that does not read.
   */
  records: RecordChanges;
}

/** A file to save: its new content, and what it holds now, in the same form. */
export interface SavedFile {
  content: FileContent;
  current: FileContent;
}
