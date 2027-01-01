/**
 * The places of a Markdown file that read in two ways, where the compile writes the same text for
 * both. Most are a heading that a layout's title fits, which the classification takes as a title.
 * Where the readings conflict, an ingest asks the person which one it is.
 */
import type { BlockPlace } from '../compile/compiled-changes.ts';
import { sealOf } from '../compile/item-compile.ts';

/**
 * Why a place reads in two ways.
 *
 * - `start`: a heading or a separator starts an item, or is text of the item before it.
 * - `level`: the same, for a heading that the compile writes at another level as an item's title.
 * - `replacement`: the same, inside text that a replacement of the format can have written.
 * - `separator`: a line that looks like a separator that the compile fills in starts an item, or is
 *   text of the item before it.
 * - `layout`: the text of a layout stands there alone, with no text of an item.
 * - `list`: a list, or paragraphs in a style that writes the marks of a list.
 */
export type UnsureCause = 'start' | 'level' | 'replacement' | 'separator' | 'layout' | 'list';

/** One way to read a place: a new item, text of the item before, a list, or text in a style. */
export type ReadingName = 'item' | 'text' | 'list' | 'style';

/** An item that a reading makes, or part of one. */
export interface MadeItem {
  /** Its title. None where its layout writes no title. */
  title?: string;
  /** Where its own text stands in the file. None where a replacement runs across an edge of it. */
  text?: BlockPlace;
}

/** What one reading of a place makes. */
export interface PlaceReading {
  /** Names the reading, for an answer. */
  reading: ReadingName;
  /** The items at the place, in the file's order. */
  items: MadeItem[];
  /** The style of the paragraphs there, where the reading gives them one. */
  style?: string;
  /**
   * What the compile writes otherwise than the file by this reading, and not by the other one, in
   * words. Only a place whose readings conflict has it. None where this reading changes nothing alone.
   */
  otherwise?: string[];
}

/** A place of a file that reads in two ways, before it has its ID. */
export interface FoundPlace {
  /** What makes the place read in two ways. */
  cause: UnsureCause;
  /** Where it starts in the file. */
  start: number;
  /** Both readings. */
  readings: [PlaceReading, PlaceReading];
  /** The reading that the classification goes by. */
  taken: ReadingName;
  /** Whether a person chose that reading. */
  isAnswered?: true;
}

/** A place of a file that reads in two ways. */
export interface UnsurePlace extends FoundPlace {
  /**
   * Names the place for an answer. It stays the same while the file and the rules do, and the style
   * and the replacements that the place reads by.
   */
  id: string;
  /** The line that it starts on, from 1. */
  line: number;
  /** The words of that line. */
  words: string;
}

/** The answers of a person, by the ID of each place. */
export type ReadingAnswers = ReadonlyMap<string, ReadingName>;

/** A place of a file by what its readings go by: a list with its style, or a start of a section. */
export type PlaceKey =
  | { kind: 'list'; start: number; style: string }
  | { kind: 'start'; start: number };

/** Gives the reading that a person chose for a place. */
export type AnswerAt = (place: PlaceKey) => ReadingName | undefined;

/** The key of a place that reads in two ways. */
export const keyOf = ({ start, readings: [, { style }] }: FoundPlace): PlaceKey =>
  style === undefined ? { kind: 'start', start } : { kind: 'list', start, style };

/** How many characters of a seal name a place. */
const ID_LENGTH = 10;

/**
 * Names the places of a file, by its path, its text, the rules that read it, and what the readings of
 * each place go by.
 *
 * @param startsBy - What of the format a start of a section reads by.
 */
export function placeIds(
  file: string,
  text: string,
  rules: unknown,
  startsBy: (start: number) => unknown,
) {
  let seal: string | undefined;
  return (place: PlaceKey): string => {
    seal ??= sealOf([file, text, rules]);
    const by = place.kind === 'list' ? place.style : startsBy(place.start);
    return sealOf([seal, place.kind, place.start, by]).slice(0, ID_LENGTH);
  };
}

/** Whether an ingest asks the person about a place: the readings conflict, and no one chose one. */
export const isOpen = ({ cause, isAnswered }: FoundPlace): boolean =>
  cause !== 'start' && isAnswered !== true;
