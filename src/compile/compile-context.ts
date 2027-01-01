/** What a compile knows beside the text that its placeholders are in. */
import type { CompileOptions } from './compile.ts';
import type { CompileGroup } from './compile-group.ts';
import type { Counts, FoundCounts } from './counts.ts';
import type { HierarchicalNumbers } from '../document/numbering.ts';

/** What only a whole compile knows: numbers, positions and counts, and when it runs. */
export interface CompileContext {
  /** The hierarchical numbers, from `hierarchicalNumbers`. */
  numbers: HierarchicalNumbers;
  /** Each compiled item's position in the compile, from 1. */
  positions: Map<string, number>;
  now: Date;
  /** Hears each read of `now`, as `CompileOptions.onClockRead` does. */
  onClockRead?: CompileOptions['onClockRead'];
  /** The compile group, which `<$compilegroup>` names. The Draft folder by default. */
  group?: CompileGroup | undefined;
  /** How many documents the compile takes. */
  documents: number;
  /** The counts that the caller gives, in place of those of the compiled text. */
  counts?: Counts | undefined;
  /** Hears each placeholder that can take its value from the rest of the project, as `Hears` says. */
  onShared?: Hears | undefined;
  /** What an earlier evaluation of the same compile found, which this one writes. */
  found?: Found | undefined;
}

/** What only the end of a compile knows, so one evaluation finds it and the next one writes it. */
export interface Found {
  /**
   * The words and characters of the compiled text. Nothing until an evaluation has every number,
   * since a number is a word too.
   */
  counts?: FoundCounts;
  /** The number of each keyword, by its stream and its name, such as `n:figure:map`. */
  keyed: ReadonlyMap<string, number>;
  /** The number of each stream at the end of each document, by the document's binder ID. */
  streams: ReadonlyMap<string, ReadonlyMap<string, number>>;
}

/**
 * Hears each placeholder that takes its value from more than its own item, such as a number, a count,
 * a place, a date, an image or an included text.
 */
export type Hears = (placeholder: string) => void;

/** What a compile takes that the uncompile runs again, besides its options. */
export interface RepeatedCompile extends CompileOptions {
  /**
   * The counts of the compile at the last commit, which every count writes. So an edit that changes
   * a count changes only its own words.
   */
  counts?: Counts | undefined;
  /** Hears each placeholder that can take its value from the rest of the project. */
  onShared?: Hears | undefined;
  /**
   * Marks each range of the text with the settings that shaped it, which `sectionShapes` reads. The
   * text stays the same. A compile without it makes no such marks.
   */
  keepsShapers?: boolean | undefined;
  /** The custom field whose values name the files, in a compile to many files. */
  field?: string | undefined;
}

/** The project's names that placeholders read, from the compile settings or the command line. */
export interface ProjectNames {
  projectTitle: string;
  abbreviatedTitle: string;
  author: string;
  forename: string;
  surname: string;
}
