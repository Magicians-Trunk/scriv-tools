/** What the record of a project has of each file, and whether it can prove which side of a page changed. */
import type { BinderItem } from '../binder/binder-item.ts';
import { stampTime } from '../xml/dates.ts';

/** What a record has of a file as it last came in or went out. */
export interface TextRecord {
  /** What `textRecord` or `sharedRecord` gave of it. */
  text: string;
  /** The time of the last write of any item's text before the record, in milliseconds. */
  at: number;
  /** The items that something wrote between the record and another one that an undo took out. */
  written?: readonly string[];
  /**
   * The items, by ID, whose text and file both changed with no word to the record, as a pull changes them.
   * It is `all` where a save ended with no record. The record then proves nothing of those items.
   */
  unsure?: 'all' | readonly string[];
}

/** What the record of a project has of a folder. */
export interface TextRecords {
  /** What it has of each file, by its path from the folder. */
  files: Readonly<Record<string, TextRecord>>;
  /** When something last wrote the text of each item, by ID, in milliseconds. It can leave out an old one. */
  written: Readonly<Record<string, number>>;
  /** The items that an ingest made, by ID, and whose text nothing wrote since. */
  made?: readonly string[];
}

/** Records that have nothing. */
export const NO_RECORDS: TextRecords = { files: {}, written: {} };

/** Whether the record of a file proves what an item was. */
export const isUnsure = ({ unsure = [] }: TextRecord, item: string): boolean =>
  unsure === 'all' || unsure.includes(item);

/** Whether something wrote an item since the record of a file. The binder keeps the time of a new title. */
export const isWrittenSince = (
  { at, written = [] }: TextRecord,
  { id, modified }: Pick<BinderItem, 'id' | 'modified'>,
  times: TextRecords['written'],
): boolean => written.includes(id) || (times[id] ?? 0) > at || stampTime(modified) > at;
