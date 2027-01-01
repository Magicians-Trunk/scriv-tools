/**
 * The notes of a paragraph that a Markdown does not show at all, such as an annotation that the
 * compile leaves out. No change to the Markdown can take one out, so each stays between the words
 * that it stands between.
 */
import type { Match } from '../compare/diff.ts';
import { EditError } from '../edit/edit-pieces.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { IsHidden } from './markdown-pieces.ts';

/** Why a note that the Markdown does not show can't stay where it is, with what to do. */
const NO_PLACE =
  "The change replaces the words on both sides of a footnote or annotation that the file doesn't show, so its new place can't be told. To bring the change in, make it in the project.";

/** A note that the Markdown does not show, and its place among the new words. */
export interface UnshownNote {
  piece: Inline;
  /** How many characters of the new words come before it. */
  at: number;
  /** How many of the paragraph's notes that the Markdown shows come before it. */
  after: number;
}

/** A paragraph as the Markdown shows it, without the notes that it does not show. */
export const seenOf = (paragraph: WrittenParagraph, isUnshown: IsHidden): WrittenParagraph =>
  paragraph.text.some(isUnshown)
    ? { ...paragraph, text: paragraph.text.filter((piece) => !isUnshown(piece)) }
    : paragraph;

/** Where a place among the old words is among the new ones: beside the character that it was beside. */
function placeNow(at: number, words: string, value: string, runs: readonly Match[]): number {
  if (at === 0) {
    return 0;
  }
  if (at === words.length) {
    return value.length;
  }
  const placeOf = (character: number) => {
    const run = runs.find(({ a, length }) => a <= character && character < a + length);
    return run && run.b + character - run.a;
  };
  const before = placeOf(at - 1);
  const place = before === undefined ? placeOf(at) : before + 1;
  if (place === undefined) {
    throw new EditError(NO_PLACE);
  }
  return place;
}

/**
 * The notes of a paragraph that the Markdown does not show, in order, each with its place now.
 *
 * @param was - The paragraph.
 * @param isUnshown - Which notes the Markdown does not show.
 * @param words - The paragraph's words, without its notes.
 * @param value - Its words now.
 * @param runs - The characters that stayed, as `matches` gives them.
 * @throws {@link EditError} When the words on both sides of one went.
 */
export function unshownNotes(
  was: WrittenParagraph,
  isUnshown: IsHidden,
  words: string,
  value: string,
  runs: readonly Match[],
): UnshownNote[] {
  const notes: UnshownNote[] = [];
  let at = 0;
  let after = 0;
  for (const piece of was.text) {
    if (isUnshown(piece)) {
      notes.push({ piece, at: placeNow(at, words, value, runs), after });
    } else if (piece.note) {
      after += 1;
    } else {
      at += piece.text.length;
    }
  }
  return notes;
}
