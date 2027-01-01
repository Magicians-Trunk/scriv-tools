/** What an intake of Markdown files comes to. */
import type { UpdatedFile } from '../compile/updated-files.ts';
import type { ChangeSet } from '../compile/change-set.ts';
import type { FormEdits } from './item-forms.ts';
import type { AddedRawStyle } from './raw-style.ts';
import type { ItemDocumentsChange } from '../project/save-types.ts';
import type { HeldEmptyLines } from './held-empty-lines.ts';

/** A file or folder to give a new path. */
export interface Renamed {
  /** Its path now. */
  from: string;
  /** Its new path. */
  to: string;
}

/** What the intake of files comes to. */
export interface Ingested extends FormEdits {
  /** The raw markup style that the compile format got, where it had none and a file needed one. */
  rawStyle?: AddedRawStyle;
  /** The titles of the items added to the binder. */
  added: string[];
  /** The file of each item that an edit is for, by the ID of the item. */
  fileOf?: ReadonlyMap<string, string>;
  /**
   * Each file and folder that became a new item, with a new name that carries its item's ID, so
   * that the next intake ties it to that item. Rename them, in order, once the project is saved.
   */
  renames: Renamed[];
  /**
   * With a classification, the changes to each file that items already hold, as the uncompile
   * gives them with the project now as its base. The intake makes them, as `applyChangeSet` makes
   * a change set, and leaves out each change that cannot map back and each tie. None where the
   * intake takes in no such file.
   */
  uncompiled?: ChangeSet;
  /**
   * The documents that the made changes of `uncompiled` give, to save beside the documents of the
   * edits. Each existing item with new text names a snapshot of its text, which the save takes
   * first where it overwrites the text.
   */
  documents?: Map<string, ItemDocumentsChange>;
  /**
   * What stays out of a file that comes in, in words, with the file's path, such as front matter that
   * no item holds alone, the empty lines of a list, or the italics of a footnote.
   */
  left?: string[];
  /**
   * With a classification, what stands between the folder and the project with no change to a file,
   * in words, each with its file's path: a file that is gone, and text of an item that the compile
   * leaves out.
   */
  standing?: string[];
  /** Each link or comment that went out of the project, by the file or by the person's answer, in words. */
  linksOut?: string[];
  /** Each comment that went with its words to another item, with its whole text, in words. */
  commentsMoved?: string[];
  /**
   * With a classification, each link of a new file to a file of the folder that stays an address, in
   * words, with why.
   */
  linksPlain?: string[];
  /**
   * With a classification, each file of the project whose wrapped lines join, or whose empty lines the
   * compile writes otherwise, in words.
   */
  writtenOtherwise?: string[];
  /**
   * With a classification, the empty lines of each file that items already hold, where the compile
   * writes more or fewer, by the file's path from the folder.
   */
  emptyLines?: ReadonlyMap<string, HeldEmptyLines>;
  /** With a classification, each file that changed items that the project had, by its path. */
  updated?: UpdatedFile[];
  /**
   * With a classification, each file that items already hold and whose text is in the project as a whole,
   * by its path.
   */
  heldWhole?: string[];
}
