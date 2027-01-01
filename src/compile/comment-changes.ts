/** What an uncompile does with the comments whose words a change moved or took out. */
import type { Comment } from '../document/document.ts';
import type { CommentPlace } from './comment-lines.ts';
import type { OutReason } from './comment-out.ts';

/** A comment, with the words of a new file that it goes on. */
export interface PlacedComment extends CommentPlace {
  /** The comment, as the project holds it. */
  comment: Comment;
}

/** A comment that goes out of the project, since no compiled file has its words. */
export interface CommentOut {
  /** The binder ID of the item that held it. */
  item: string;
  /** The compiled file that held its words, by its path now. */
  file: string;
  /** Its whole text. */
  text: string;
  /** The words that it was on. */
  words: string;
  /** Whether it is a linked footnote, whose marker the compile writes after its words. */
  isFootnote: boolean;
  /** Why it goes out. */
  why: OutReason;
}

/** A comment that goes with its words to another item, a new document or a new file. */
export interface CommentMove {
  /** The binder ID of the item that held it. */
  item: string;
  /** The whole text of the comment. */
  comment: string;
  /** The file that held its words, by its path now. */
  from: string;
  /** The file that holds them now. */
  to: string;
  /** The binder ID of the item or the new document that takes it, or the path of the new file. */
  toItem: string;
  /** What takes it, in words. None for a new file, which `to` names. */
  holder?: string;
  /** The words that it was on. */
  words: string;
  /** The words that it is on now, with the word on each side of them. */
  now: string;
  /** Whether it is a linked footnote. */
  isFootnote: boolean;
  /** Whether the old item keeps it too, since the whole item goes to the Trash or out of the compile. */
  isCopy: boolean;
}

/**
 * A comment whose words moved, and can be at more than one place. No place changes until the person
 * says where it goes.
 */
export interface UnsureComment {
  /** The compiled file that held the words, by its path now. */
  file: string;
  /** The binder ID of the item that holds the comment. */
  item: string;
  /** The comment's ID. */
  id: string;
  /** Which stretch of its words it is, from 0. */
  nth: number;
  /** The whole text of the comment. */
  text: string;
  /** The words that it is on. */
  words: string;
  /** Whether it is a linked footnote. */
  isFootnote: boolean;
  /** Whether the item keeps it in each case, since the whole item goes to the Trash or out of the compile. */
  isWhole: boolean;
  /** Each place: its name, what holds it, by its title or its file, and its words. */
  places: {
    /** Names the place, for a `CommentAnswer`. */
    spot: string;
    /** What holds the place, by its title or its file. */
    holder: string;
    /** The words at the place. */
    words: string;
  }[];
  /** The binder IDs of the items of the project that hold a place. */
  holders: string[];
}
