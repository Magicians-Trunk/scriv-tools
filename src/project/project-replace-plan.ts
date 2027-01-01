/**
 * What Project Replace plans to change in an item, which `planReplace` gives and `makeReplace`
 * makes.
 */
import type { BinderItem } from '../binder/binder-item.ts';
import type { DocumentEdit } from '../edit/editable.ts';
import type { SnapshotFound } from './project-search.ts';

/** A text with its matches replaced, and how many there were. */
export interface Replaced {
  /** The text, its matches replaced. */
  text: string;
  /** How many matches it had. */
  count: number;
}

/** What a replace changes in one item. */
export interface PlannedItem {
  /** The item. */
  item: BinderItem;
  /** How many matches it has, a title's left blank among them. */
  count: number;
  /** Its new title, and how many matches that changes. */
  title?: Replaced;
  /** Its new synopsis, and how many matches that changes. */
  synopsis?: Replaced;
  /** The edits to its text. */
  content?: DocumentEdit[];
  /** The edits to its notes. */
  notes?: DocumentEdit[];
  /** Each text custom field it changes: the field's ID, its new text, and how many matches. */
  custom?: (Replaced & {
    /** The field's ID. */
    id: string;
  })[];
  /**
   * Each snapshot it changes, by its date, with the edits to its text, and what the search read of
   * it, so that the replace and the copy kept for Undo read and parse its RTF no more.
   */
  snapshots?: (Pick<SnapshotFound, 'document' | 'held'> & {
    /** The snapshot's date, as Scrivener stamps it. */
    date: string;
    /** The edits to the snapshot's text. */
    edits: DocumentEdit[];
  })[];
}
