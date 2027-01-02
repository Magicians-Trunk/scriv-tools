/**
 * The typed edits of one paragraph that reads otherwise in the new version: each change to its
 * words one edit, with the edits of all else that changed in it.
 */
import { wordHunks } from '../compare/word-hunks.ts';
import type { Changed } from '../compare/document-compare.ts';
import { plainText, wordsOf } from '../compare/text-compare.ts';
import type { Inline, ReadParagraph } from './edit-pieces.ts';
import type { DocumentEdit } from './editable.ts';
import { paragraphEdits } from './paragraph-edits.ts';
import { same } from '../rtf/rich-text.ts';

/** A paragraph that reads otherwise in the new version, as its two readings: all an edit needs. */
export type Paired = { kind: 'changed' } & Changed<ReadParagraph>;

/** The pieces of a stretch of a paragraph's text. */
function piecesBetween(text: Inline[], start: number, end: number): Inline[] {
  let at = 0;
  return text
    .filter(({ note }) => note === undefined)
    .flatMap((piece) => {
      const from = Math.max(start - at, 0);
      const to = Math.min(end - at, piece.text.length);
      at += piece.text.length;
      return from < to ? [{ ...piece, text: piece.text.slice(from, to) }] : [];
    });
}

/**
 * New words for those they take the place of. Words that look as those did go as text alone, so
 * that they keep the font and all else the text holds there, which pieces have no way to say.
 */
function wordsFor([old]: Inline[], pieces: Inline[]): string | Inline[] {
  const [piece] = pieces;
  const alike =
    old && piece && pieces.length === 1 && same({ ...old, text: '' }, { ...piece, text: '' });
  return alike ? piece.text : pieces;
}

type Replace = Extract<DocumentEdit, { kind: 'replace' }>;

const isReplace = (edit: DocumentEdit): edit is Replace => edit.kind === 'replace';

/** Whether an edit puts in pieces a word's place cannot say: a note, or what goes after one. */
const holdsNote = (edit: DocumentEdit) =>
  (edit.kind === 'inlines' && edit.text.length > 0) ||
  (edit.kind === 'replace' &&
    typeof edit.text !== 'string' &&
    edit.text.some(({ note }) => note !== undefined));

/** A replacement, with the style that goes cleared first, as new text takes the style it replaces. */
function wordEdits(
  place: { paragraph: number; start: number; end: number },
  old: Inline[],
  pieces: Inline[],
): DocumentEdit[] {
  const text = wordsFor(old, pieces);
  const replace: DocumentEdit = { kind: 'replace', ...place, text };
  const clears =
    typeof text !== 'string' &&
    place.end > place.start &&
    old.some(({ style }) => style !== undefined);
  return clears ? [{ kind: 'character', ...place }, replace] : [replace];
}

/**
 * A paragraph's edits, each change to its text one edit to the words it changes: the unit a person
 * reads, chooses and rejects, so two changes to one word are one conflict. `beside` is the words of
 * another version of the paragraph: a change that fits at more than one place goes where that
 * version has it.
 */
export function typedEdits({ was, now }: Paired, beside?: string): DocumentEdit[] {
  const edits = paragraphEdits('', [was], [now]).map(({ edit }) => edit);
  const before = plainText(was.text);
  const after = plainText(now.text);
  const { paragraph } = was;
  const words = wordHunks(before, after, beside).flatMap(({ start, end, nowStart, nowEnd }) =>
    wordEdits(
      { paragraph, start, end },
      piecesBetween(was.text, start, Math.max(end, start + 1)),
      piecesBetween(now.text, nowStart, nowEnd),
    ),
  );
  if (edits.some(holdsNote)) {
    return edits;
  }
  const gone = edits.filter(isReplace).filter((edit) => !keepsWords(edit, before));
  const clearsGone = (edit: DocumentEdit) =>
    edit.kind === 'character' &&
    gone.some(({ start, end }) => start === edit.start && end === edit.end);
  const kept = edits.filter((edit) => !gone.some((each) => each === edit) && !clearsGone(edit));
  return [...kept, ...words];
}

/** Whether a replacement leaves its words as they read, which changes only a link. */
function keepsWords(edit: Replace, before: string): boolean {
  return wordsOf(edit.text) === before.slice(edit.start, edit.end);
}
