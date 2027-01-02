/**
 * The edits to the words of a paragraph that the words leave unsure, for the rebase of one side's
 * edits over the other's. Where a word stands twice, or moves, nothing says which one a person meant,
 * so a merge can not know the right text. Each of these is a conflict.
 */
import { wordRuns } from '../compare/align.ts';
import { wordsOf } from '../compare/text-compare.ts';
import type { DocumentEdit } from './editable.ts';
import { isRange, rebaseEdits, sameEdit } from './edit-rebase.ts';
import type { EditConflict, Range, Ties } from './edit-rebase.ts';

type Replace = Extract<DocumentEdit, { kind: 'replace' }>;

const takesWords = (edit: DocumentEdit): edit is Replace =>
  edit.kind === 'replace' && edit.start < edit.end;

/**
 * The stretch of repeated words that an edit takes one of, as in "that that". None for any other
 * edit. Nothing says which of them its author took.
 */
function repeatedBy(edit: DocumentEdit, text: string): { start: number; end: number } | undefined {
  if (!takesWords(edit) || wordsOf(edit.text) !== '') {
    return undefined;
  }
  let { start, end } = edit;
  while (start > 0 && text[start - 1] === text[end - 1 - (edit.start - start)]) {
    start -= 1;
  }
  while (end < text.length && text[end] === text[edit.start + (end - edit.end)]) {
    end += 1;
  }
  return end - start >= 2 * (edit.end - edit.start) ? { start, end } : undefined;
}

const typesWords = (edit: DocumentEdit): edit is Replace =>
  edit.kind === 'replace' && edit.start === edit.end && wordsOf(edit.text).trim() !== '';

/** Whether both sides type words at one place, where only space can stand between the two. */
function areAtOnePlace(edit: Range, mate: Range, text: string): boolean {
  const [from, to] = [Math.min(edit.start, mate.start), Math.max(edit.start, mate.start)];
  return (
    typesWords(edit) &&
    typesWords(mate) &&
    !sameEdit(edit, mate) &&
    text.slice(from, to).trim() === ''
  );
}

/** Whether one side takes one of some repeated words, and the other takes or changes one of them. */
function isUnsure(edit: DocumentEdit, mate: DocumentEdit, text: string): boolean {
  if (
    !takesWords(edit) ||
    !takesWords(mate) ||
    edit.paragraph !== mate.paragraph ||
    sameEdit(edit, mate)
  ) {
    return false;
  }
  return [repeatedBy(edit, text), repeatedBy(mate, text)].some(
    (repeated, at) =>
      repeated !== undefined &&
      repeated.start < [mate, edit][at]!.end &&
      [mate, edit][at]!.start < repeated.end,
  );
}

/** Whether one edit takes a word that another one puts in. */
function movesWord(from: DocumentEdit, to: DocumentEdit, text: string): boolean {
  if (!takesWords(from) || to.kind !== 'replace') {
    return false;
  }
  const { runs } = wordRuns(text.slice(from.start, from.end), wordsOf(to.text));
  return runs.length > 0;
}

/** Whether no word stands between two edits to a paragraph, in either order. */
const isBesideOf = (
  one: Pick<Range, 'start' | 'end'>,
  other: Pick<Range, 'start' | 'end'>,
  text: string,
) =>
  wordRuns(text.slice(Math.min(one.end, other.end), Math.max(one.start, other.start)), '').was
    .length === 0;

/**
 * The edit of some to a paragraph that moves a word to or from another one, right across an edit of
 * the other side. Nothing says then which side of the word that edit goes.
 */
export function movedAcross<Place extends Pick<Range, 'start' | 'end'>>(
  edit: Range,
  edits: readonly Range[],
  mates: readonly Place[],
  text: string,
): Place | undefined {
  const others = edits.filter(
    (other) => movesWord(edit, other, text) || movesWord(other, edit, text),
  );
  return mates.find(
    (mate) =>
      isBesideOf(edit, mate, text) &&
      others.some((other) => {
        const [first, last] = edit.start < other.start ? [edit, other] : [other, edit];
        return first.end <= mate.start && mate.end <= last.start && isBesideOf(other, mate, text);
      }),
  );
}

/** Edits moved over others, each with the edit that it was. */
export interface Moved {
  edits: { from: DocumentEdit; to: DocumentEdit }[];
  conflicts: EditConflict[];
}

/**
 * Moves the edits to the words of a paragraph over those that ours made. One that the words leave
 * unsure is a conflict.
 */
export function overWords(
  edits: readonly Range[],
  over: readonly DocumentEdit[],
  text: string,
  ties?: Ties,
): Moved {
  const made: Moved = { edits: [], conflicts: [] };
  const paragraph = edits[0]!.paragraph;
  const mates = over.filter(isRange).filter((mate) => mate.paragraph === paragraph);
  for (const edit of edits) {
    const unsure =
      mates.find((mate) => areAtOnePlace(edit, mate, text) || isUnsure(edit, mate, text)) ??
      movedAcross(edit, edits, mates, text);
    const { edits: moved, conflicts } = unsure
      ? { edits: [], conflicts: [{ reason: 'words' as const, edit, over: unsure }] }
      : rebaseEdits([edit], over, ties);
    made.edits.push(...moved.map((to) => ({ from: edit, to })));
    made.conflicts.push(...conflicts);
  }
  return made;
}
