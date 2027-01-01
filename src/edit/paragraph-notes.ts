/** A paragraph's notes through an edit: which became which, and the moves that stop. */
import type { Inline, ReadParagraph } from './edit-pieces.ts';
import type { DocumentEdit } from './editable.ts';
import type { TableShape } from './table-shape.ts';
import type { Cell } from './paragraph-cells.ts';
import { same } from '../rtf/rich-text.ts';
import { commonEnd, commonStart } from '../compare/text-compare.ts';

/** The notes that hold text, which can change and stay the note they were. */
const WORDED: ReadonlySet<Inline['note']> = new Set(['footnote', 'annotation', 'preserved']);

/** Whether two notes can be one picture. A reader that asks for no keys tells them by their names. */
const isOnePicture = (was: Inline, now: Inline) =>
  was.key === undefined || now.key === undefined || was.key === now.key;

/** A note without its key, which says no more than which picture it is. */
const keyless = ({ key: _key, ...note }: Inline) => note;

/** What a note keeps as another: nothing if it cannot, or what text stays, and itself. */
export function keeps(was: Inline, now: Inline): number {
  if (was.note !== now.note) {
    return 0;
  }
  if (!WORDED.has(was.note)) {
    return isOnePicture(was, now) && same(keyless(was), keyless(now)) ? 1 : 0;
  }
  const start = commonStart(was.text, now.text);
  return 1 + start + commonEnd(was.text, now.text, start);
}

/** Whether a note is another as it was: nothing of it changed. */
const unchanged = (was: Inline, now: Inline) =>
  was.note === now.note && was.text === now.text && isOnePicture(was, now) ? 1 : 0;

/** Which notes became which, in order: the pairs that keep the most, by a table from the end. */
export function pairNotes(old: Cell[], next: Cell[], score: (was: Inline, now: Inline) => number) {
  const was = old.flatMap(({ note }, at) => (note ? [{ at, inline: note.inline }] : []));
  const now = next.flatMap(({ note }, at) => (note ? [{ at, inline: note.inline }] : []));
  const best = was.map(() => now.map(() => 0));
  const bestFrom = (a: number, b: number) => best[a]?.[b] ?? 0;
  const kept = (a: number, b: number) => score(was[a]!.inline, now[b]!.inline);
  for (let a = was.length - 1; a >= 0; a -= 1) {
    for (let b = now.length - 1; b >= 0; b -= 1) {
      const paired = kept(a, b);
      const pairing = paired > 0 ? paired + bestFrom(a + 1, b + 1) : 0;
      best[a]![b] = Math.max(pairing, bestFrom(a + 1, b), bestFrom(a, b + 1));
    }
  }
  const pairs: { a: number; b: number }[] = [];
  let a = 0;
  let b = 0;
  while (a < was.length && b < now.length) {
    const paired = kept(a, b);
    if (paired > 0 && bestFrom(a, b) === paired + bestFrom(a + 1, b + 1)) {
      pairs.push({ a: was[a]!.at, b: now[b]!.at });
      a += 1;
      b += 1;
    } else if (bestFrom(a + 1, b) >= bestFrom(a, b + 1)) {
      a += 1;
    } else {
      b += 1;
    }
  }
  return pairs;
}

/**
 * Which of `was` paragraphs became which of `now`, in order, where their words do not say. As
 * many pair as the fewer side has: those whose notes keep the most by `score`, and else by their
 * place. So a paragraph added beside one that holds a note leaves the note in its own paragraph.
 * A score is never below nothing, so where both sides have as many, each pairs with the one in
 * its place, and the library scores none.
 */
export function pairByNotes(was: number, now: number, score: (a: number, b: number) => number) {
  if (was === now) {
    return Array.from({ length: was }, (_, at): [number, number] => [at, at]);
  }
  const best = Array.from({ length: was + 1 }, () => Array.from({ length: now + 1 }, () => 0));
  const pairing = (a: number, b: number) => score(a, b) + best[a + 1]![b + 1]!;
  // Only the side with more leaves any out, and only as many as it has more.
  const skipping = (a: number, b: number) => {
    if (a - b < was - now) {
      return best[a + 1]![b]!;
    }
    return b - a < now - was ? best[a]![b + 1]! : -1;
  };
  for (let a = was - 1; a >= 0; a -= 1) {
    for (let b = now - 1; b >= 0; b -= 1) {
      best[a]![b] = Math.max(pairing(a, b), skipping(a, b));
    }
  }
  const pairs: [number, number][] = [];
  for (let a = 0, b = 0; a < was && b < now;) {
    if (best[a]![b] === pairing(a, b)) {
      pairs.push([a++, b++]);
    } else if (a - b < was - now) {
      a += 1;
    } else {
      b += 1;
    }
  }
  return pairs;
}

/** Whether notes that stayed as they were now come in another order: one moved across another. */
export function reordered(old: Cell[], next: Cell[]): boolean {
  const left = next.flatMap(({ note }) => (note ? [note.inline] : []));
  const stayed = old.filter(({ note }) => {
    const at = note ? left.findIndex((now) => unchanged(note.inline, now)) : -1;
    if (at >= 0) {
      left.splice(at, 1);
    }
    return at >= 0;
  });
  return pairNotes(old, next, unchanged).length < stayed.length;
}

/** Says whether a note, by its paragraph and which piece of it, holds more than plain words. */
export type FormattedNote = (paragraph: number, piece: number) => boolean;

const indexesFrom = (first: number, count: number) =>
  Array.from({ length: count }, (_, at) => first + at);

/** A table's paragraphs as an edit shapes it: those it keeps, by index, and the new ones. */
const shaped = (rows: TableShape) => rows.flat(2);

/**
 * The paragraphs an edit takes away: those it removes, and those of a table it shapes that the
 * table no longer holds.
 */
function paragraphsGone(edit: DocumentEdit): number[] {
  if (edit.kind === 'remove') {
    return indexesFrom(edit.first, edit.count);
  }
  if (edit.kind !== 'table') {
    return [];
  }
  const kept = new Set(shaped(edit.rows));
  return indexesFrom(edit.first, edit.count).filter((paragraph) => !kept.has(paragraph));
}

/** The notes edits take out of paragraphs, and out with paragraphs, each with where it was. */
function notesGone(edits: DocumentEdit[], before: ReadParagraph[]) {
  const read = new Map(before.map(({ paragraph, text }) => [paragraph, text]));
  const from = (paragraph: number, pieces: number[]) =>
    pieces.map((piece) => ({ paragraph, piece, inline: read.get(paragraph)![piece]! }));
  return edits.flatMap((edit) => {
    if (edit.kind === 'inlines') {
      return from(edit.paragraph, indexesFrom(edit.first, edit.count));
    }
    return paragraphsGone(edit).flatMap((paragraph) =>
      from(paragraph, indexesFrom(0, read.get(paragraph)!.length)),
    );
  });
}

/** The text an edit puts in, one for each paragraph. */
function editTexts(edit: DocumentEdit) {
  if (edit.kind === 'replace' || edit.kind === 'inlines') {
    return [edit.text];
  }
  if (edit.kind === 'table') {
    return shaped(edit.rows).flatMap((paragraph) =>
      typeof paragraph === 'number' ? [] : [paragraph.text],
    );
  }
  return edit.kind === 'insert' ? edit.paragraphs.map(({ text }) => text) : [];
}

/** The notes edits put in, in a paragraph or with a new one, a table's among them. */
function notesAdded(edits: DocumentEdit[]): Inline[] {
  const texts = edits.flatMap(editTexts);
  return texts.flat().filter((piece): piece is Inline => typeof piece !== 'string' && !!piece.note);
}

/**
 * Whether edits take a note that holds bold text, a link or the like out of one paragraph and put
 * its words in another: made again there, it would be those words alone.
 */
export function movesFormattedNote(
  edits: DocumentEdit[],
  before: ReadParagraph[],
  formatted: FormattedNote | undefined,
): boolean {
  const added = notesAdded(edits);
  return notesGone(edits, before).some(
    ({ paragraph, piece, inline }) =>
      WORDED.has(inline.note) &&
      added.some((now) => unchanged(inline, now)) &&
      (formatted?.(paragraph, piece) ?? true),
  );
}
