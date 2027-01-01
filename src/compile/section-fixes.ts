/** What can become of a section whose whole compiled text went, and what took its text. */

/** A subdocument that moves out of an item that moves to the Trash, so that it stays out of it. */
export interface TrashMove {
  /** The binder ID of the subdocument. */
  item: string;
  /**
   * The binder ID of the item whose place it takes: the outermost of the items above it that move
   * to the Trash.
   */
  place: string;
}

/** A place that takes text of a section that went. */
export interface TakenBy {
  /** The title of the item or the new document, or the path of the new file. */
  name: string;
  /** Whether a sentence of the section stands there whole, and so is no chance. */
  isSure: boolean;
}

/** The fix that the person picks for a section whose whole compiled text went from a file. */
export interface SectionAnswer {
  /** The compiled file, by its path now. */
  file: string;
  /** The binder ID of the item. */
  item: string;
  /** Which fix it is. */
  fix: SectionFix['fix'];
}

/** A section whose whole compiled text went, with the fix that the person picked. */
export type PickedSection = SectionFix & Pick<SectionAnswer, 'file' | 'item'>;

/** What each fix of a section comes with. */
export interface FixAround {
  /** The items in the section, with none between, whose own sections went too, where any did. */
  inner?: string[];
  /** The other compiled files that no longer compile to what they hold, where there are any. */
  others?: string[];
  /** The fix can't go to every section that went from the file, since they compile to other text. */
  isNotForAll?: true;
}

/** A fix for a section whose whole compiled text went. */
export type SectionFix = FixAround &
  (
    | {
        /**
         * The item moves to the Trash. Its subdocuments that don't stay out of the Trash, in its
         * place.
         */
        fix: 'trash';
        /** The subdocuments that move out and still compile, in order. */
        moves: TrashMove[];
      }
    | {
        /** The item's Include in Compile turns off. */
        fix: 'exclude';
      }
  );
