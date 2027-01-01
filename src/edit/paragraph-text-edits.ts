/**
 * The edits that change one paragraph's text into another's: only the characters that differ
 * change, its notes stay the notes they were, and each stretch keeps the look it had.
 */
import { matches } from '../compare/diff.ts';
import type { Match } from '../compare/diff.ts';
import { EditError } from './edit-pieces.ts';
import type { Inline } from './edit-pieces.ts';
import type { DocumentEdit } from './editable.ts';
import { cellsOf, lookEdits, piecesOf } from './paragraph-cells.ts';
import type { Cell, MarkStyles } from './paragraph-cells.ts';
import { keeps, pairNotes, reordered } from './paragraph-notes.ts';

/** The edits for characters that stayed, each stretch that changed its look alike in one. */
function matchedEdits(paragraph: number, old: Cell[], next: Cell[], marks: MarkStyles) {
  const edits: DocumentEdit[] = [];
  for (let at = 0; at < old.length;) {
    let end = at + 1;
    const first = old[at]!;
    const alike = (index: number) =>
      old[index]!.seen === first.seen &&
      old[index]!.held === first.held &&
      next[index]!.seen === next[at]!.seen;
    while (end < old.length && alike(end)) {
      end += 1;
    }
    const last = old[end - 1]!;
    if (first.seen !== next[at]!.seen) {
      const stop = last.offset + last.text.length;
      const stretch = { paragraph, start: first.offset, end: stop, held: first.held };
      edits.push(...lookEdits(stretch, first.look, next[at]!.look, marks));
    }
    at = end;
  }
  return edits;
}

const keyOf = ({ key }: Cell) => key;
/** A cell's key with its look, so that it matches only one that looks the same. */
const lookKey = ({ key, seen }: Cell) => `${key}\u0000${seen}`;

/** How the library lines cells' keys up: the runs of them that match. */
type LineUp = (was: string[], now: string[]) => Match[];

/** The places where two lists of one length hold the same, as runs that match. */
function inPlace(was: string[], now: string[]): Match[] {
  const found: Match[] = [];
  was.forEach((key, at) => {
    if (key !== now[at]) {
      return;
    }
    const last = found.at(-1);
    if (last && last.a + last.length === at) {
      last.length += 1;
    } else {
      found.push({ a: at, b: at, length: 1 });
    }
  });
  return found;
}

/**
 * Text replaced, by the pieces it was in, and what takes the place of each: where as many
 * characters come as go, each piece's place is plain, and each goes out in its own formatting.
 * Otherwise all of it goes as one, in the formatting of what it starts with.
 */
function piecewise(gone: Cell[], added: Cell[]): [Cell[], Cell[]][] {
  const plain = added.every(({ note, look }) => !note && !look.link);
  if (gone.length !== added.length || !plain) {
    return [[gone, added]];
  }
  const pieces = Map.groupBy(gone.entries(), ([, { piece }]) => piece);
  return [...pieces.values()].map((cells) => [
    cells.map(([, cell]) => cell),
    added.slice(cells[0]![0], cells.at(-1)![0] + 1),
  ]);
}

/**
 * The runs of one look among cells from `start` to `end`, each to where it ends. A note is a run
 * of its own, which matches no other.
 */
function runsOf(cells: Cell[], start: number, end: number): { seen: string; end: number }[] {
  const found: { seen: string; end: number }[] = [];
  for (let at = start; at < end; at += 1) {
    const { seen, note } = cells[at]!;
    const last = found.at(-1);
    if (last && !note && last.seen === seen) {
      last.end = at + 1;
    } else {
      found.push({ seen: note ? `${at}` : seen, end: at + 1 });
    }
  }
  return found;
}

/**
 * Runs that match, less each character at their ends that changes to the look of new text beside
 * it. The person typed the new text with that character in it, so it goes in with that text. The
 * library writes a style they share once around all of it, and does not cut it where the
 * character was.
 */
function joinedMatches(found: Match[], old: Cell[], next: Cell[]): Match[] {
  const kept = next.map(() => false);
  for (const { b, length } of found) {
    kept.fill(true, b, b + length);
  }
  const joins = (a: number, b: number, beside: number) =>
    kept[beside] === false &&
    next[beside]!.seen === next[b]!.seen &&
    old[a]!.seen !== next[b]!.seen;
  return found.flatMap((match) => {
    let { a, b, length } = match;
    for (; length > 0 && joins(a, b, b - 1); a += 1, b += 1, length -= 1) {
      kept[b] = false;
    }
    for (; length > 0 && joins(a + length - 1, b + length - 1, b + length); length -= 1) {
      kept[b + length - 1] = false;
    }
    return length > 0 ? [{ a, b, length }] : [];
  });
}

/** The styles new text's bold and italic go in: none for a mark the text there has as a look. */
function marksBeside(there: (Cell | undefined)[], marks: MarkStyles): MarkStyles {
  const asLook = (mark: 'bold' | 'italic', style: string | undefined) =>
    there.some((cell) => cell?.look[mark] && cell.held !== style);
  return {
    ...(asLook('bold', marks.strong) ? {} : { strong: marks.strong }),
    ...(asLook('italic', marks.emphasis) ? {} : { emphasis: marks.emphasis }),
  };
}

/** A paragraph's cells before and after a change, and the styles its marks go in. */
interface Change {
  old: Cell[];
  next: Cell[];
  paragraph: number;
  marks: MarkStyles;
}

/**
 * The edits for the cells that nothing lines up between `a` and `oldEnd` before, and `b` and
 * `newEnd` after: text that changed, text new beside a note, and notes that went.
 */
function gapEdits(
  { old, next, paragraph, marks }: Change,
  a: number,
  b: number,
  oldEnd: number,
  newEnd: number,
): DocumentEdit[] {
  const edits: DocumentEdit[] = [];
  const gone = old.slice(a, oldEnd);
  const text = gone.filter(({ note }) => !note);
  const added = next.slice(b, newEnd);
  const previous = old[a - 1];
  const [first] = text;
  const last = text.at(-1);
  const pieces = piecesOf(added, marksBeside([previous, old[oldEnd]], marks));
  if (first && last) {
    for (const [was, now] of piecewise(text, added)) {
      const end = was.at(-1)!.offset + was.at(-1)!.text.length;
      const range = { paragraph, start: was[0]!.offset, end };
      edits.push({ kind: 'replace', ...range, text: piecesOf(now, marksBeside(was, marks)) });
    }
  } else if (previous?.note && added.length > 0) {
    const at = previous.note.piece + 1;
    edits.push({ kind: 'inlines', paragraph, first: at, count: 0, text: pieces });
  } else if (added.length > 0) {
    const start = previous ? previous.offset + previous.text.length : 0;
    edits.push({ kind: 'replace', paragraph, start, end: start, text: pieces });
  }
  for (const { note } of gone) {
    if (note) {
      edits.push({ kind: 'inlines', paragraph, first: note.piece, count: 1, text: [] });
    }
  }
  return edits;
}

/**
 * The edits that change a paragraph's text and how it looks, from the last back. It pairs its
 * notes first, and lines up the text between them apart. So a note whose words changed stays the
 * note it was, with all else it holds, whatever comes or goes beside it. A note moved across
 * another would come back as words alone, so that stops.
 */
export function textEdits(
  paragraph: number,
  before: Inline[],
  after: Inline[],
  marks: MarkStyles,
): DocumentEdit[] {
  const old = cellsOf(before, marks);
  const next = cellsOf(after, marks);
  if (reordered(old, next)) {
    throw new EditError('The change moves a footnote, annotation or picture past another one.');
  }
  const edits: DocumentEdit[] = [];
  let a = 0;
  let b = 0;
  const gap = (oldEnd: number, newEnd: number) => {
    if (a === oldEnd && b === newEnd) {
      return;
    }
    edits.push(...gapEdits({ old, next, paragraph, marks }, a, b, oldEnd, newEnd));
  };
  const characters = (oldEnd: number, newEnd: number, lined: LineUp = matches) => {
    const from = { a, b };
    const cells = [old.slice(a, oldEnd), next.slice(b, newEnd)] as const;
    const found = lined(cells[0].map(keyOf), cells[1].map(keyOf));
    for (const match of joinedMatches(found, ...cells)) {
      gap(from.a + match.a, from.b + match.b);
      a = from.a + match.a + match.length;
      b = from.b + match.b + match.length;
      const kept = old.slice(from.a + match.a, a);
      edits.push(...matchedEdits(paragraph, kept, next.slice(from.b + match.b, b), marks));
    }
    gap(oldEnd, newEnd);
    [a, b] = [oldEnd, newEnd];
  };
  // Where the runs of one look come in the same order, each run's words change apart. So the
  // library lines up no character with one in another run, and each keeps the look its run has.
  // It lines up a run as long as it was place by place, so the formatting its text had stays
  // where it was, though the form shows none of it.
  const paired = (oldEnd: number, newEnd: number) => {
    const was = runsOf(old, a, oldEnd);
    const now = runsOf(next, b, newEnd);
    const alike = was.length === now.length && was.every((run, at) => run.seen === now[at]!.seen);
    if (!alike) {
      return false;
    }
    was.forEach((run, at) => {
      const end = now[at]!.end;
      characters(run.end, end, run.end - a === end - b ? inPlace : matches);
    });
    return true;
  };
  const runs = (oldEnd: number, newEnd: number) => {
    if (!paired(oldEnd, newEnd)) {
      characters(oldEnd, newEnd);
    }
  };
  // Otherwise the library lines up first what still looks the same, and pairs the runs between it.
  const stretch = (oldEnd: number, newEnd: number) => {
    if (paired(oldEnd, newEnd)) {
      return;
    }
    const from = { a, b };
    const keys = [old.slice(a, oldEnd).map(lookKey), next.slice(b, newEnd).map(lookKey)] as const;
    for (const match of matches(...keys)) {
      runs(from.a + match.a, from.b + match.b);
      a = from.a + match.a + match.length;
      b = from.b + match.b + match.length;
    }
    runs(oldEnd, newEnd);
  };
  for (const pair of pairNotes(old, next, keeps)) {
    stretch(pair.a, pair.b);
    const { piece, inline } = old[pair.a]!.note!;
    const { text } = next[pair.b]!.note!.inline;
    if (inline.text !== text) {
      edits.push({ kind: 'note', paragraph, piece, text });
    }
    a = pair.a + 1;
    b = pair.b + 1;
  }
  stretch(old.length, next.length);
  return edits.toReversed();
}
