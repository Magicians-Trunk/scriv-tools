/**
 * A whole file's text run back through the replacement rows, with each place that the rows moved.
 * A row's text can hold a line break, or run across lines, so the text runs back whole, and a place
 * in the file's own text has its place in the text run back.
 */
import type { RowBack } from '../compile/text-steps-back.ts';

/** One match that a row turned back, in the text before the pass and in the text after it. */
interface Edit {
  /** Where the match starts in the text before the pass. */
  from: number;
  /** Where the match ends in the text before the pass. */
  to: number;
  /** Where what it turned into starts in the text after the pass. */
  start: number;
  /** Where what it turned into ends in the text after the pass. */
  end: number;
}

/**
 * A piece of a file's own text, run back on its own: `head`, then the whole text run back from `from`
 * to `to`, and then `tail`. Only the ends of a piece run back again, so a long piece costs no more
 * than a short one.
 */
export interface OwnText {
  /** Its length. */
  length: number;
  /** Where the part that it shares with the whole text run back starts there. */
  from: number;
  /** Where that part ends there. */
  to: number;
  /** The length of the text before that part. */
  headLength: number;
  /** Its text between two places in it, as a string's `slice` gives it. */
  slice: (start: number, end: number) => string;
}

/** A file's text run back, and where a place in its own text falls in it. */
export interface PlacesBack {
  /** The text, run back. */
  back: string;
  /**
   * Where a place in the file's own text falls in the text run back. A place inside a match that
   * a row turned back falls at the start of what it turned into.
   */
  backOf: (at: number) => number;
  /**
   * Whether a place in the file's own text falls inside a match that a row turned back. The
   * compile runs the rows on each item before it adds the separators, so no match that it made
   * crosses a separator. A match that holds the place is one that this run back over the whole file
   * took in across a separator, so the place can also start the next item's own text, which runs
   * back on its own, or end the item before, whose own text runs back without what follows it.
   */
  splits: (at: number) => boolean;
  /** The file's own text from one place to another, run back on its own. */
  own: (from: number, end: number) => OwnText;
}

/** One row run back over a text from a place in it on, with the place of each match. */
function passOf(text: string, { pattern, back }: RowBack, at = 0): { text: string; edits: Edit[] } {
  const edits: Edit[] = [];
  let written = '';
  let last = 0;
  pattern.lastIndex = at;
  for (const found of text.matchAll(pattern)) {
    written += text.slice(last, found.index);
    const start = written.length;
    written += back(found[0]);
    last = found.index + found[0].length;
    edits.push({ from: found.index, to: last, start, end: written.length });
  }
  pattern.lastIndex = 0;
  return { text: written + text.slice(last), edits };
}

/** The last match of a pass that starts at or before a place in the text before it, if any. */
function matchBefore(edits: readonly Edit[], at: number): Edit | undefined {
  let low = 0;
  let high = edits.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    [low, high] = edits[middle]!.from <= at ? [middle + 1, high] : [low, middle];
  }
  return edits[low - 1];
}

/** Where a place in the text before a pass falls in the text after it. */
function afterPass(edits: readonly Edit[], at: number): number {
  const edit = matchBefore(edits, at);
  if (edit === undefined) {
    return at;
  }
  return at < edit.to ? edit.start : at + edit.end - edit.to;
}

/** The match of a pass that holds a place in the text before it, after its start, if any. */
function holding(edits: readonly Edit[], at: number): Edit | undefined {
  const edit = matchBefore(edits, at);
  return edit !== undefined && edit.from < at && at < edit.to ? edit : undefined;
}

/** One row's pass: the text before it, and its matches. */
interface Pass {
  /** The text before the pass. */
  before: string;
  /** Each match that the row turned back, in order. */
  edits: Edit[];
}

/** The text run back through each row, one pass each, with the matches of each pass. */
function passesOf(text: string, rows: readonly RowBack[]): { back: string; passes: Pass[] } {
  let back = text;
  const passes: Pass[] = [];
  for (const row of rows) {
    const pass = passOf(back, row);
    passes.push({ before: back, edits: pass.edits });
    back = pass.text;
  }
  return { back, passes };
}

/** The most that the pattern of a row reads after its match: one character of two code units. */
const READ_AFTER = 2;

/** An accent, or half of a character: one that a Whole Word row reads past, or not on its own. */
const UNCLEAR = /[\p{M}\p{Cs}]$/u;

/**
 * Whether a row can start at a place and read the same, whatever stands before the character before
 * it. A Whole Word row reads back past accents, to the letter that they are on.
 */
const isClear = (text: string, at: number) =>
  at <= 0 || at >= text.length || !UNCLEAR.test(text.charAt(at - 1));

/** The first clear place at or after a place in a text. */
function clearAfter(text: string, at: number): number {
  let place = Math.min(at, text.length);
  while (!isClear(text, place)) {
    place += 1;
  }
  return place;
}

/** The last clear place at or before a place in a text that no match of a pass holds. */
function clearBefore({ before, edits }: Pass, at: number): number {
  let place = Math.max(at, 0);
  for (;;) {
    const held = holding(edits, place);
    if (held === undefined && isClear(before, place)) {
      return place;
    }
    place = held?.from ?? place - 1;
  }
}

/** The start of a piece, run back on its own up to where the whole text takes the same matches. */
interface OwnStart {
  /** Where the two start to take the same matches, in the text before each pass. */
  places: number[];
  /** The piece's text up to there, run back. */
  head: string;
  /** Where that is in the whole text run back. */
  from: number;
}

/** The end of a piece, run back on its own from where the whole text takes the same matches. */
interface OwnEnd {
  /** Where the two stop to take the same matches, in the text before each pass. */
  places: number[];
  /** Where that is in the whole text run back. */
  to: number;
  /** The piece's text from there on, run back. */
  tail: string;
}

/**
 * One pass over the start of a piece: over `head`, and then the whole text from `from`. From a place
 * that no match of either holds, the two take the same matches.
 */
function startPass(
  { before, edits }: Pass,
  row: RowBack,
  { head, from }: Pick<OwnStart, 'head' | 'from'>,
): Pick<OwnStart, 'head' | 'from'> & { place: number } {
  let place = clearAfter(before, from + 1);
  for (;;) {
    const near = head + before.slice(from, place + row.longest + READ_AFTER);
    const pass = passOf(near, row);
    const at = head.length + place - from;
    const own = holding(pass.edits, at);
    const whole = holding(edits, place);
    if (own === undefined && whole === undefined) {
      const written = pass.text.slice(0, afterPass(pass.edits, at));
      return { head: written, from: afterPass(edits, place), place };
    }
    const past = Math.max(whole?.to ?? 0, own === undefined ? 0 : place + own.to - at);
    place = clearAfter(before, past);
  }
}

/** The start of the piece from a place in the file's own text. */
function startOf(passes: readonly Pass[], rows: readonly RowBack[], at: number): OwnStart {
  const places: number[] = [];
  let start = { head: '', from: at };
  passes.forEach((pass, index) => {
    const { place, ...next } = startPass(pass, rows[index]!, start);
    places.push(place);
    start = next;
  });
  return { places, ...start };
}

/** The end of the piece to a place in the file's own text. */
function endOf(passes: readonly Pass[], rows: readonly RowBack[], at: number): OwnEnd {
  const places: number[] = [];
  let to = at;
  let tail = '';
  passes.forEach((pass, index) => {
    const row = rows[index]!;
    // A match that starts before here reads nothing past `to`, so both texts take it.
    const place = clearBefore(pass, to - row.longest - READ_AFTER);
    const seen = Math.min(place, 1);
    const near = pass.before.slice(place - seen, to) + tail;
    tail = passOf(near, row, seen).text.slice(seen);
    to = afterPass(pass.edits, place);
    places.push(place);
  });
  return { places, to, tail };
}

/** What `make` gives for each place, made once. */
function once<Made>(make: (at: number) => Made): (at: number) => Made {
  const made = new Map<number, Made>();
  return (at) => {
    const found = made.get(at) ?? make(at);
    made.set(at, found);
    return found;
  };
}

/** A piece as its three parts, the middle one from the whole text run back. */
function ownText(
  back: string,
  head: string,
  { from, to }: { from: number; to: number },
  tail: string,
) {
  const shared = to - from;
  const inTail = (at: number) => Math.max(0, at - head.length - shared);
  const inBack = (at: number) => from + Math.min(shared, Math.max(0, at - head.length));
  return {
    length: head.length + shared + tail.length,
    from,
    to,
    headLength: head.length,
    slice: (start: number, end: number) =>
      head.slice(start, end) +
      back.slice(inBack(start), inBack(end)) +
      tail.slice(inTail(start), inTail(end)),
  };
}

/**
 * Runs the rows back over a file's whole text, one pass each, in order.
 *
 * The rows match literal text, and each pass takes the leftmost match from where its last match
 * ended. So a piece of the text, run back on its own, takes the same matches as the whole text
 * between two places: the first that no match of either holds after the piece's start, and the last
 * from where a match could read past the piece's end. `own` runs only the text outside those two
 * places back again. Where they meet, it runs the piece back whole.
 *
 * @param text - The file's own text.
 * @param rows - The rows that run back, in the order they run back, as `rowsBack` gives them.
 * @returns The text run back, and where a place in the file's text falls in it.
 */
export function placesBack(text: string, rows: readonly RowBack[]): PlacesBack {
  const { back, passes } = passesOf(text, rows);
  const backOf = (at: number) => passes.reduce((place, { edits }) => afterPass(edits, place), at);
  const splits = (at: number) => {
    let place = at;
    for (const { edits } of passes) {
      if (holding(edits, place) !== undefined) {
        return true;
      }
      place = afterPass(edits, place);
    }
    return false;
  };
  const startAt = once((at) => startOf(passes, rows, at));
  const endAt = once((at) => endOf(passes, rows, at));
  const own = (from: number, end: number) => {
    const start = startAt(from);
    const stop = endAt(end);
    if (start.places.some((place, index) => place > stop.places[index]!)) {
      const at = backOf(end);
      return ownText(back, passesOf(text.slice(from, end), rows).back, { from: at, to: at }, '');
    }
    return ownText(back, start.head, { from: start.from, to: stop.to }, stop.tail);
  };
  return { back, backOf, splits, own };
}

/**
 * The place in a text whose place in the text run back is `at`: the first such place, or the last.
 * None where a match that a row turned back runs across `at`, so that no place falls there.
 *
 * @param backOf - Where a place in the text falls in the text run back, as `placesBack` gives it.
 * @param length - The text's length.
 * @param at - The place in the text run back.
 * @param which - The first place that falls at `at`, or the last.
 * @returns The place in the text, or none.
 */
export function placeAtBack(
  backOf: (at: number) => number,
  length: number,
  at: number,
  which: 'first' | 'last',
): number | undefined {
  // A place further on never falls before one that comes earlier, so the search halves.
  const past = (place: number) => (which === 'first' ? backOf(place) >= at : backOf(place) > at);
  let low = 0;
  let high = length + 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    [low, high] = past(middle) ? [low, middle] : [middle + 1, high];
  }
  const place = which === 'first' ? low : low - 1;
  return place >= 0 && place <= length && backOf(place) === at ? place : undefined;
}
