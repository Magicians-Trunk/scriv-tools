/**
 * The rules by which an ingest by the Source rules treats the files of a folder and the items of the
 * project. Each rule is a setting, and the code that decides it looks its value up here.
 */

/** What an ingest by the Source rules does where more than one answer is sound. */
export interface IngestSettings {
  /** A file with a path that no item keeps: `items` makes an item of each of its sections. */
  newFile: 'items';
  /** A file that the project compiles, and that changed: `update` changes the items it came from. */
  changedFile: 'update';
  /**
   * A file that the folder does not hold: `keep` leaves its items as they are, and names them. A
   * file that moved is not such a file, once `item ingest` pairs it with its items.
   */
  deletedFile: 'keep';
  /**
   * An item's title that differs from the heading of its file: `file` gives the item the heading,
   * and the result names the title before and after.
   */
  changedTitle: 'file';
  /** A snapshot of an item: `changed-text` takes one of each text that the ingest writes over. */
  snapshot: 'changed-text';
  /** A change to a file that can't map back to an item: `name` keeps it out, and names it. */
  lostChange: 'name';
}

/** The settings of an ingest that gives none of its own. */
export const INGEST_SETTINGS: IngestSettings = {
  newFile: 'items',
  changedFile: 'update',
  deletedFile: 'keep',
  changedTitle: 'file',
  snapshot: 'changed-text',
  lostChange: 'name',
};
