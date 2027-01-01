/**
 * The moves between two places of which only one half maps back: of footnotes, and of paragraphs. A
 * run of a file's changes that finds such a move runs again, with both halves refused.
 */
import type { UnsureMove } from './change-set.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { halvesApart, takenApart } from './moved-notes.ts';
import type { MovedNotes } from './moved-notes.ts';
import { partedMoves } from './moved-paragraphs.ts';
import type { NewDocuments } from './new-documents.ts';
import type { NoMapBack } from './no-map-back.ts';
import type { HeldParts } from './other-halves.ts';
import type { Committed, ReadFile } from './recompile.ts';

/** The moves whose halves a run of a file's changes refuses: of footnotes, and of paragraphs. */
export interface Apart {
  /** The footnotes that moved between two items, by their markers. */
  notes: MovedNotes;
  /** The items that gave or took a paragraph whose other half can't map back, each with why. */
  items: ReadonlyMap<string, NoMapBack[]>;
  /**
   * The places in the file now of the changes whose new document took a paragraph whose other
   * half can't map back, each with why.
   */
  documents: ReadonlyMap<number, NoMapBack[]>;
  /** The pairs of paragraphs among them that may be one move, or two changes. */
  unsure: readonly UnsureMove[];
  /** The pairs of paragraphs that the person says are two changes. */
  twoChanges: readonly UnsureMove[];
  /** The items of those moves whose refused half a placeholder's words refuse. */
  placeheld: ReadonlySet<string>;
  /** The parts that stay out, since their words may be the other half of a move. */
  held: HeldParts;
}

/** The moves that the first run of a file's changes refuses: none. */
export const NOTHING_APART: Apart = {
  notes: new Map(),
  items: new Map(),
  documents: new Map(),
  unsure: [],
  twoChanges: [],
  placeheld: new Set(),
  held: new Map(),
};

/**
 * What a run reads of the paragraphs with placeholders that move: the blocks of the compile that
 * changes took out of the file and those that they changed, and the moves it refuses.
 */
export function takingOf(changes: readonly CompiledChange[], apart: Apart, markdown: string) {
  const blocks = changes.flatMap(({ was, now }) =>
    was === undefined
      ? []
      : [{ was, now: now === undefined ? '' : markdown.slice(now.start, now.end) }],
  );
  const written = changes.flatMap(({ now }) =>
    now === undefined ? [] : [markdown.slice(now.start, now.end)],
  );
  const takes = new Map<string, Set<string>>();
  return {
    blocks,
    written,
    takes,
    apart: apart.items,
    parted: apart.documents,
    placeheld: apart.placeheld,
    held: apart.held,
  };
}

/** The moves that a run must refuse too, where it found a move with only one half back. */
export function moreApart(
  committed: Committed,
  apart: Apart,
  file: ReadFile,
  now: string,
  markdown: string,
  changes: readonly CompiledChange[],
  noMapBack: ReadonlyMap<CompiledChange, NoMapBack[]>,
  { made, takers }: Pick<NewDocuments, 'made' | 'takers'>,
): Apart | undefined {
  const notes = halvesApart(file.marked, markdown, changes, noMapBack, file.notes.moved, made);
  const items = takenApart(file.takes, noMapBack);
  const parted = partedMoves(
    committed,
    { file: now, twoChanges: apart.twoChanges },
    file.marked,
    markdown,
    changes,
    noMapBack,
    made,
    takers,
  );
  const taken = [...items.items].map((item): [string, NoMapBack[]] => [
    item,
    [{ reason: 'paragraph-half' }],
  ]);
  const grew =
    [...notes.notes.keys()].some((marker) => !apart.notes.has(marker)) ||
    [...items.items, ...parted.items.keys()].some((item) => !apart.items.has(item)) ||
    [...parted.documents.keys()].some((at) => !apart.documents.has(at));
  return grew
    ? {
        notes: new Map([...apart.notes, ...notes.notes]),
        items: new Map([...parted.items, ...taken, ...apart.items]),
        documents: new Map([...parted.documents, ...apart.documents]),
        twoChanges: apart.twoChanges,
        held: apart.held,
        unsure: [...apart.unsure, ...parted.unsure],
        placeheld: new Set([...apart.placeheld, ...notes.placeheld, ...items.placeheld]),
      }
    : undefined;
}
