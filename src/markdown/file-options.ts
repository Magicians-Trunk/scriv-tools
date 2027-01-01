/** What a person or a read of the files says of how to classify one file. */
import type { ReadingAnswers } from './unsure-places.ts';

/** How to classify one file. */
export interface FileOptions {
  /**
   * Whether a footnote keeps its place in any section, not only in the one that refers to it, as in
   * a file that the compile wrote, which holds every footnote at its end.
   */
  notesAnywhere?: boolean;
  /**
   * Whether the footnotes at the end of a file are in no section, so that each goes to the text
   * that refers to it. A format with a raw markup style keeps them where they stand.
   */
  notesApart?: boolean;
  /** What its text leaves out of the file, in words, as `leftByText` gives it. */
  left?: readonly string[];
  /** The level at which the item of the file's first section lands, where it is known. */
  landsAt?: number | undefined;
  /** The reading that a person chose for each place, by the place's ID. */
  answers?: ReadingAnswers | undefined;
  /** Whether each place that can start an item or be text is text, where a person chose neither. */
  asOneItem?: boolean;
}
