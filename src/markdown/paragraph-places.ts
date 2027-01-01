/**
 * The places of the paragraphs that Markdown reads as, among those that it came from. A table goes
 * and comes as one, so nothing stands between its cells.
 */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';

/** Whether a paragraph is a list item with nothing in it, which Markdown shows by its mark alone. */
const isEmptyItem = ({ text, list }: WrittenParagraph) => text.length === 0 && list !== undefined;

/** Paragraphs that go and come as one: the cells of a table, or a paragraph alone. */
interface Unit {
  /** The place of its first paragraph. */
  at: number;
  paragraphs: WrittenParagraph[];
}

/** The paragraphs that the Markdown came from as units. One that `isAlone` is a unit by itself. */
function unitsOf(
  paragraphs: readonly WrittenParagraph[],
  isAlone: (at: number) => boolean,
): Unit[] {
  const units: Unit[] = [];
  for (const [at, paragraph] of paragraphs.entries()) {
    const isNext =
      paragraph.cell !== undefined &&
      paragraphs[at - 1]?.cell?.table === paragraph.cell.table &&
      !isAlone(at) &&
      !isAlone(at - 1);
    if (isNext) {
      units.at(-1)!.paragraphs.push(paragraph);
    } else {
      units.push({ at, paragraphs: [paragraph] });
    }
  }
  return units;
}

/** What came: the paragraphs of a block, or of a table. */
interface Came {
  paragraphs: WrittenParagraph[];
  /** The place of the unit that they take the place of, if of any. */
  over: number | undefined;
}

/** What the blocks of some Markdown read as. */
interface Blocks {
  /** The paragraphs of each block. */
  written: readonly WrittenParagraph[][];
  /** The number of the table that each block is a cell of, if it is one. */
  tables: readonly (number | undefined)[];
}

/** The blocks as they come, each table as one, in the first place that a cell of it takes. */
function cameOf(
  { written, tables }: Blocks,
  placeOf: (block: number) => number | undefined,
): Came[] {
  const all: Came[] = [];
  for (const [block, paragraphs] of written.entries()) {
    const over = placeOf(block);
    const table = tables[block];
    if (table !== undefined && table === tables[block - 1]) {
      const came = all.at(-1)!;
      came.paragraphs.push(...paragraphs);
      came.over ??= over;
    } else {
      all.push({ paragraphs: [...paragraphs], over });
    }
  }
  return all;
}

/** Whether what came is a list item. */
const isItem = (came: Came | undefined) => came?.paragraphs[0]?.list !== undefined;

/**
 * The paragraphs in their places: each block's where the paragraph it came from was, new ones
 * before the next that stayed, and each paragraph Markdown does not show where it was. A table is
 * whole, in one place. A paragraph or a table that went, with no new one in its place, takes the
 * empty paragraph before it, else the one after it. So does a table that the items of a list take
 * the place of. A list item that had no words goes alone, as
 * one that a person began and ended.
 *
 * @param before - The paragraphs that the Markdown came from.
 * @param blocks - What the blocks of the Markdown read as.
 * @param pairs - The place in `before` that each block came from.
 * @param isShown - The places in `before` that Markdown shows.
 * @param stays - The places that stay whatever the Markdown leaves out, as `keeps`, and those that
 *   come back with a block that stands for them, as `moved`.
 * @returns The paragraphs.
 */
export function inPlace(
  before: readonly WrittenParagraph[],
  blocks: Blocks,
  pairs: ReadonlyMap<number, number>,
  isShown: ReadonlySet<number>,
  { keeps, moved }: { keeps: ReadonlySet<number>; moved: ReadonlySet<number> },
): WrittenParagraph[] {
  const units = unitsOf(before, (at) => keeps.has(at) || moved.has(at));
  const unitAt = new Map(
    units.flatMap(({ at, paragraphs }) => paragraphs.map((_, part) => [at + part, at] as const)),
  );
  const came = cameOf(blocks, (block) => unitAt.get(pairs.get(block)!));
  /** The last of what came in the place of each unit. */
  const lastOver = new Map(came.map(({ over }, at) => [over, at]));
  const result: WrittenParagraph[] = [];
  let next = 0;
  // The empty paragraphs that go with a paragraph that went, by their place in `result`, if no
  // new paragraph comes in its place.
  const going = new Set<number>();
  let waiting: number[] = [];
  let takesNext = false;
  /** The gap since the last paragraph that stayed ends, with new blocks in it or none. */
  const closeGap = (isFilled: boolean) => {
    if (!isFilled) {
      waiting.forEach((place) => going.add(place));
    }
    waiting = [];
    takesNext = false;
  };
  for (const { at, paragraphs } of units) {
    const last = lastOver.get(at);
    if (last !== undefined) {
      closeGap(came[next]!.over !== at);
      result.push(...came.slice(next, last + 1).flatMap((each) => each.paragraphs));
      next = last + 1;
      // The cells that went beside one that a list item takes the place of leave the list whole.
      takesNext = paragraphs.length > 1 && isItem(came[last]) && isItem(came[next]);
    } else if (keeps.has(at) || moved.has(at)) {
      result.push(...(moved.has(at) ? [] : paragraphs));
      takesNext = false;
    } else if (!isShown.has(at)) {
      if (takesNext) {
        waiting.push(result.length);
        takesNext = false;
      }
      result.push(...paragraphs);
    } else if (isEmptyItem(paragraphs[0]!)) {
      // It goes alone.
    } else if (
      at > 0 &&
      !isShown.has(at - 1) &&
      !keeps.has(at - 1) &&
      result.at(-1) === before[at - 1]
    ) {
      waiting.push(result.length - 1);
    } else {
      takesNext = true;
    }
  }
  closeGap(next < came.length);
  return [
    ...result.filter((_, place) => !going.has(place)),
    ...came.slice(next).flatMap(({ paragraphs }) => paragraphs),
  ];
}
