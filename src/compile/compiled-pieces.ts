/**
 * The pieces of a compiled Markdown block that more than one part of the project shares, such as
 * a run-in title and the text after it, or two items' lists that run into one. The compile's marks
 * say where each part starts. The changed words of the block, word hunk by word hunk, then fall
 * into the pieces, so that each part gets a change of its own.
 */
import type { WordHunk } from '../compare/align.ts';
import type { Mark } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { marksOf } from '../rtf/mark-index.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { divides } from './paired-stretches.ts';

/**
 * The title or the text of an item, which owns the marks of its heading or its paragraphs, or the
 * format, which owns the text that it writes between the sections.
 */
type Owner =
  | {
      /** Whether it is the item's title or its text. */
      kind: 'title' | 'text';
      /** The item's binder ID. */
      item: string;
    }
  | { kind: 'format'; item?: undefined };

/** A mark of a title or an item's text, with what owns it. */
export interface Owned extends BlockPlace {
  /** The title or the text that the mark is of. */
  owner: Owner;
}

/** A piece of a block, and the title or the text that owns it, if any does. */
export interface Piece extends BlockPlace {
  /** What owns the piece: the part whose marks it starts with. None in a block of no part. */
  owner?: Owner;
}

/** What owns a mark: a title, an item's text or the format. None for any other mark. */
function ownerOf(mark: Mark, text: string): Owner | undefined {
  if (mark.kind === 'heading') {
    return { kind: 'title', item: mark.heading };
  }
  if (mark.kind === 'format') {
    return divides(text.slice(mark.start, mark.end)) ? { kind: 'format' } : undefined;
  }
  return mark.kind === 'source' ? { kind: 'text', item: mark.item } : undefined;
}

/** Whether two owners are the same part of the same item. */
const same = (a: Owner | undefined, b: Owner) => a?.kind === b.kind && a.item === b.item;

/** A mark with what owns it, or none for a mark that nothing owns. */
function asOwned(mark: Mark, text: string): Owned[] {
  const owner = ownerOf(mark, text);
  return owner === undefined ? [] : [{ start: mark.start, end: mark.end, owner }];
}

/** The marks that start in a block, each with the title or the text that owns it, in order. */
export function ownedIn(compiled: BoundText, block: BlockPlace): Owned[] {
  return marksOf(compiled)
    .all.startingIn(block)
    .filter((mark) => mark.start < mark.end)
    .toSorted((a, b) => a.start - b.start)
    .flatMap((mark) => asOwned(mark, compiled.text));
}

/**
 * The pieces of a block, one for each title and each item's text in it, in order. A piece runs
 * from where the first mark of its part starts to where the next piece starts. The first starts
 * where the block does, and the last ends where it does. A block of one part, or of none, is one
 * piece.
 */
export function piecesOf(compiled: BoundText, block: BlockPlace): Piece[] {
  const pieces: Piece[] = [{ ...block }];
  for (const { start, owner } of ownedIn(compiled, block)) {
    const last = pieces.at(-1)!;
    if (last.owner === undefined) {
      last.owner = owner;
    } else if (!same(last.owner, owner)) {
      last.end = start;
      pieces.push({ start, end: block.end, owner });
    }
  }
  return pieces;
}

/** Whether a word hunk stands in the piece: within it, or, with no words, at its start. */
export function within(hunk: WordHunk, { start, end }: BlockPlace, last: boolean): boolean {
  if (hunk.start === hunk.end) {
    return start <= hunk.start && (hunk.start < end || (last && hunk.start === end));
  }
  return hunk.start < end && start < hunk.end;
}

/**
 * Where a place in the old block is in the new one. Within words that went, it is where they
 * were. Elsewhere the text up to the next hunk reads the same, so it moves as the hunk before it
 * moved the text.
 */
export function nowOf(hunks: readonly WordHunk[], at: number): number {
  const inside = hunks.find((hunk) => hunk.start < at && at < hunk.end);
  if (inside !== undefined) {
    return inside.nowStart;
  }
  const prior = hunks.filter((hunk) => hunk.end < at || (hunk.end === at && hunk.start < at));
  const last = prior.at(-1);
  return last === undefined ? at : at - last.end + last.nowEnd;
}

/**
 * Words that only went, moved to where they best start and end a paragraph or a list line, when
 * they cross from one piece into another. Such words can sit anywhere along text that repeats on
 * both sides of them, as the marker `* ` of each list line does, and the word alignment chose a
 * place with nothing to go on. Moved to where the marks of the lines start, each piece loses its
 * own lines, each with its marker. They move only along text that repeats as they move, between
 * `low` and `high`, where the hunks beside them end and start, so that the text without them
 * reads the same. Of two places as good, the nearer wins.
 */
export function moved(
  hunk: WordHunk,
  [low, high]: [number, number],
  text: string,
  pieces: readonly BlockPlace[],
  starts: ReadonlySet<number>,
): WordHunk {
  const { start, end, nowStart } = hunk;
  if (
    nowStart !== hunk.nowEnd ||
    !pieces.some((piece) => start < piece.start && piece.start < end)
  ) {
    return hunk;
  }
  let first = 0;
  while (start + first > low && text[start + first - 1] === text[end + first - 1]) {
    first -= 1;
  }
  let last = 0;
  while (end + last < high && text[start + last] === text[end + last]) {
    last += 1;
  }
  const score = (by: number) => Number(starts.has(start + by)) + Number(starts.has(end + by));
  let by = 0;
  for (let each = first; each <= last; each += 1) {
    if (score(each) > score(by) || (score(each) === score(by) && Math.abs(each) < Math.abs(by))) {
      by = each;
    }
  }
  return { start: start + by, end: end + by, nowStart: nowStart + by, nowEnd: nowStart + by };
}

/**
 * Words that only came, moved out of what a layout writes between two parts, to where the text of a part
 * starts or ends. Such words can stand on either side of text that repeats in them, as the space after
 * the marker `* ` of a list line does. So words typed before the first word of a part can seem to stand
 * in the marker. They move only between `low` and `high`, where the hunks beside them end and start.
 */
export function cameTo(
  hunk: WordHunk,
  [low, high]: [number, number],
  texts: { before: string; after: string },
  owned: readonly Owned[],
): WordHunk {
  const { start, end, nowStart, nowEnd } = hunk;
  if (start !== end || owned.some((mark) => mark.start <= start && start <= mark.end)) {
    return hunk;
  }
  const { before, after } = texts;
  const edges = new Set(owned.flatMap((mark) => [mark.start, mark.end]));
  const at = (by: number) => ({
    start: start + by,
    end: end + by,
    nowStart: nowStart + by,
    nowEnd: nowEnd + by,
  });
  for (let by = 0; start + by < high && before[start + by] === after[nowStart + by]; by += 1) {
    if (edges.has(start + by + 1)) {
      return at(by + 1);
    }
  }
  for (let by = 0; start + by > low && before[start + by - 1] === after[nowEnd + by - 1]; by -= 1) {
    if (edges.has(start + by - 1)) {
      return at(by - 1);
    }
  }
  return hunk;
}

/**
 * The pieces of a block, with the border between two moved back to where words that went across
 * it start, when the words before the border hold no mark of the first part. Those words are the
 * empty lines between the two parts, which go with the line of the second part that went with
 * them. Words after the border always hold the start of the second part's first mark, where its
 * piece starts.
 */
export function bordered(
  pieces: readonly Piece[],
  hunks: readonly WordHunk[],
  owned: readonly Owned[],
): Piece[] {
  const keeps = ({ owner }: Piece, from: number, to: number) =>
    owned.some((mark) => same(owner, mark.owner) && mark.start < to && from < mark.end);
  const moves = pieces.map((piece) => ({ ...piece }));
  for (const [at, piece] of moves.entries()) {
    const before = moves[at - 1];
    const across = hunks.find(
      (hunk) => hunk.nowStart === hunk.nowEnd && hunk.start < piece.start && piece.start < hunk.end,
    );
    if (before !== undefined && across !== undefined && !keeps(before, across.start, piece.start)) {
      piece.start = across.start;
      before.end = across.start;
    }
  }
  return moves;
}

/**
 * The pieces of a block, with two side by side made one where words that changed cross from one
 * into the other. Words that only went split, since each piece loses its own.
 */
export function splitBy(pieces: readonly Piece[], hunks: readonly WordHunk[]): Piece[] {
  const joined: Piece[] = [];
  for (const piece of pieces) {
    const last = joined.at(-1);
    const crossed = hunks.some(
      (hunk) => hunk.nowStart < hunk.nowEnd && hunk.start < piece.start && piece.start < hunk.end,
    );
    if (last !== undefined && crossed) {
      last.end = piece.end;
    } else {
      joined.push({ ...piece });
    }
  }
  return joined;
}

/**
 * Whether changed words stand in the gap that a piece ends with: past the last mark of the part
 * that owns it, before the next part starts. The empty lines between two items' lists are such a
 * gap, and what changes there goes with the item whose lines it follows.
 */
export function inGap(piece: Piece, first: WordHunk, owned: readonly Owned[]): boolean {
  const ends = owned
    .filter((mark) => piece.start <= mark.start && mark.start < piece.end)
    .filter((mark) => same(piece.owner, mark.owner))
    .map((mark) => mark.end);
  return ends.length > 0 && first.start >= Math.max(...ends);
}

/**
 * A piece without the items of a layout's own list that Markdown reads as one list with the part's, where
 * no words change in them. So the change is the part's alone, though both lists say the same.
 *
 * @param piece - The piece, by its place in the block.
 * @param hunks - The words that changed.
 * @param owned - The marks of the parts in the block.
 * @param lists - The marks of the list items in the block, a layout's too.
 */
export function besideLists(
  piece: Piece,
  hunks: readonly WordHunk[],
  owned: readonly Owned[],
  lists: readonly BlockPlace[],
): Piece {
  const { owner } = piece;
  const held = owned.filter(
    (mark) =>
      owner !== undefined &&
      same(mark.owner, owner) &&
      piece.start <= mark.start &&
      mark.start < piece.end,
  );
  if (held.length === 0) {
    return piece;
  }
  const first = Math.min(...held.map(({ start }) => start));
  const last = Math.max(...held.map(({ end }) => end));
  const isBefore = lists.some(({ start, end }) => piece.start <= start && end <= first);
  const isAfter = lists.some(({ start }) => last <= start && start < piece.end);
  return {
    ...piece,
    ...(isBefore && !hunks.some((hunk) => within(hunk, { start: piece.start, end: first }, false))
      ? { start: first }
      : {}),
    ...(isAfter && !hunks.some((hunk) => within(hunk, { start: last, end: piece.end }, true))
      ? { end: last }
      : {}),
  };
}
