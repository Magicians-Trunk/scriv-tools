/**
 * The parts of some Markdown that a document does not take: which of its paragraphs stay for each
 * of them, and where each stands among the paragraphs.
 */
import type { TablePlace } from '../edit/edit-places.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { same } from '../rtf/rich-text.ts';
import type { TextBlock } from './markdown-tree.ts';

/** A block that the form reads, with the part it is in. */
export interface Placed {
  block: TextBlock;
  part: number;
  held: boolean;
}

/** Where a part that the document does not take stands in the paragraphs. */
export interface Standing {
  /** How many of the paragraphs come before it. */
  at: number;
  /** The places of the paragraphs that it stands for, which the document keeps as they were. */
  over: number[];
}

/** The places of the paragraphs that a part stands for, from the first to the last of them. */
export interface Run {
  first: number;
  last: number;
}

/**
 * The run of paragraphs that each part the document does not take stands for: those its lines pair
 * with, and each one that no block pairs with, between the paragraphs that the nearest blocks
 * around such a part pair with. The form can't tell which part those stand for, so none goes. Each
 * run is whole, as a table or a list is, and none reaches into another.
 */
export function standingRuns(
  blocks: readonly Placed[],
  pairs: ReadonlyMap<number, number>,
  shownAt: readonly number[],
): Map<number, Run> {
  const runs = new Map<number, Run>();
  const paired = new Set(pairs.values());
  let from = -1;
  let parts: { part: number; places: number[] }[] = [];
  /** Ends the stretch between two paragraphs that blocks pair with, the second at `to`. */
  const close = (to: number) => {
    const [opening] = parts;
    if (opening) {
      for (const place of shownAt) {
        if (place > from && place < to && !paired.has(place)) {
          const own = parts.findLast(({ places }) => places.some((each) => each < place));
          (own ?? opening).places.push(place);
        }
      }
    }
    for (const { part, places } of parts) {
      if (places.length > 0) {
        runs.set(part, { first: Math.min(...places), last: Math.max(...places) });
      }
    }
    from = to;
    parts = [];
  };
  for (const [at, { part, held }] of blocks.entries()) {
    const place = pairs.get(at);
    if (held) {
      if (parts.at(-1)?.part !== part) {
        parts.push({ part, places: [] });
      }
      parts.at(-1)!.places.push(...(place === undefined ? [] : [place]));
    } else if (place !== undefined) {
      close(place);
    }
  }
  close(Infinity);
  return runs;
}

/**
 * Numbers the tables among paragraphs in order, where some of the paragraphs, those `kept`, have
 * the numbers they had before.
 */
export function tablesNumbered(
  paragraphs: WrittenParagraph[],
  kept: ReadonlySet<WrittenParagraph>,
): WrittenParagraph[] {
  if (kept.size === 0) {
    return paragraphs;
  }
  let table = -1;
  let last: { was: number; kept: boolean } | undefined;
  return paragraphs.map((paragraph) => {
    const { cell } = paragraph;
    if (!cell) {
      last = undefined;
      return paragraph;
    }
    const now = { was: cell.table, kept: kept.has(paragraph) };
    if (!last || !same(last, now)) {
      table += 1;
    }
    last = now;
    return cell.table === table ? paragraph : { ...paragraph, cell: { ...cell, table } };
  });
}

/** Where each part that the document does not take stands among the paragraphs. */
export function standings(
  all: readonly WrittenParagraph[],
  kept: readonly Placed[],
  written: readonly WrittenParagraph[][],
): Map<number, Standing> {
  const stands = new Map<number, Standing>();
  for (const [block, { part, held }] of kept.entries()) {
    if (held && !stands.has(part)) {
      const prior = written.slice(0, block).flat().at(-1);
      const at = prior === undefined ? 0 : all.lastIndexOf(prior) + 1;
      const first = all.indexOf(written[block]![0]!);
      const over = written[block]!.map((_, index) => first + index);
      stands.set(part, { at: over[0] ?? at, over });
    }
  }
  return stands;
}

/** Where each block that is a table cell's is: the count takes tables as they come. */
export function cellsOf(blocks: TextBlock[]): (TablePlace | undefined)[] {
  let table = -1;
  return blocks.map(({ shape }, at) => {
    if (shape.kind !== 'cell') {
      return undefined;
    }
    const { row, column, part } = shape;
    if (row + column + part === 0 || blocks[at - 1]?.shape.kind !== 'cell') {
      table += 1;
    }
    return { table, row, column, part };
  });
}
