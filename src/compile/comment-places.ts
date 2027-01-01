/**
 * The places that the words of a comment can be at in some lines: the same words, or words that a
 * person changed where they moved. It uses no likeness. A place is sure where the words on both sides
 * of it, the comment's own text or the whole paragraph shows it.
 */
import { alignWords } from '../compare/align.ts';
import { commentText } from '../document/document.ts';
import type { Comment } from '../document/document.ts';
import {
  isAtSameEnd,
  isBetweenWords,
  isOver,
  outside,
  placesLike,
  PROOFS,
  shareWord,
  wentTo,
} from '../markdown/words-moved.ts';
import type { WordsPlace } from '../markdown/words-moved.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { CommentPlace } from './comment-lines.ts';
import type { HeldLine } from './comment-texts.ts';
import { writtenAround } from './kept-notes-back.ts';
import { nearestWord } from './linked-notes.ts';
import { nowAt, startNow } from './text-steps-back.ts';

/** A place that a comment can go to, with what the compile wrote for the comment there. */
export interface CommentSpot extends WordsPlace, Pick<CommentPlace, 'cut' | 'note'> {
  /** Whether the comment's own text stands beside the words, which no other comment has. */
  isOwn?: boolean;
}

/** Whether the words of an old place stand in the open lines at another place than the new one. */
export const isElsewhere = (was: WordsPlace, now: WordsPlace, open: readonly string[]): boolean =>
  placesLike(was, open).some(
    ({ paragraph, start }) => paragraph !== now.paragraph || start !== now.start,
  );

/** What shows that a place is the one, the surest first. */
export const SIGN = { line: 0, own: 1, words: 2, edited: 3 } as const;

/** Where the words of a comment can be. */
export interface Found {
  /** The one place that they are sure to be at, with what shows it. */
  sure?: { place: CommentSpot; sign: number };
  /** Each place that can be theirs, where none is sure. */
  places: CommentSpot[];
}

/** What the search for the words of a comment reads. */
export interface Search {
  comment: Comment;
  /** The words, in the old lines. */
  at: WordsPlace;
  /** Whether the item keeps the comment, so that only a sure place takes it with changed words. */
  isWhole: boolean;
  /** The other places of the old lines that held words, and whose comment is not placed. */
  olds: readonly string[];
  /** The lines now. */
  now: readonly HeldLine[];
  /** The text of each line that is new or changed, and `''` for each other one. */
  open: readonly string[];
  /** Whether a new line can be an old one that a person edited in its place. */
  isInPlace: (from: number, to: number) => boolean;
  /** The places that a link has now, or that another comment took. */
  taken: readonly WordsPlace[];
  project: ScrivenerModel;
}

/** The places after which a linked footnote's own note stands, each with the note. */
function notedPlaces(
  comment: Comment,
  places: readonly WordsPlace[],
  now: readonly HeldLine[],
): CommentSpot[] {
  const says = commentText(comment);
  return places.flatMap((place) => {
    const notes = now[place.paragraph]!.notes.filter(({ at }) => at === place.end);
    const own = notes.find(({ text }) => text === says);
    // A comment of several paragraphs can't take other words, so the file's own note stays.
    const note = own ?? (comment.text.paragraphs.length === 1 ? notes[0] : undefined);
    return note === undefined ? [] : [{ ...place, note, isOwn: own !== undefined }];
  });
}

/**
 * The places that have beside them what the compile writes for the comment. A place without it is no
 * place of the comment, since the person took the comment's own text out.
 */
export function writtenPlaces(
  comment: Comment,
  places: readonly WordsPlace[],
  now: readonly HeldLine[],
  { format, settings: { text: settings } }: ScrivenerModel,
): CommentSpot[] {
  if (comment.footnote) {
    return settings.removeFootnotes ? [...places] : notedPlaces(comment, places, now);
  }
  if (settings.removeComments) {
    return [...places];
  }
  const around = writtenAround(comment, format);
  if (around === undefined) {
    // The file does not show which words the compile wrote, so a link would write them twice.
    return [];
  }
  const { before, after } = around;
  return places
    .filter(
      ({ text, start, end }) =>
        text.slice(0, start).endsWith(before) && text.startsWith(after, end),
    )
    .map((place) => ({
      ...place,
      isOwn: true,
      cut: [
        { start: place.start - before.length, end: place.start },
        { start: place.end, end: place.end + after.length },
      ].filter(({ start, end }) => start < end),
    }));
}

/** A stretch of a line without the spaces at its ends, or without what the compile wrote there. */
function trimmed(place: WordsPlace, before = '', after = ''): WordsPlace {
  let { start, end } = place;
  const { text } = place;
  while (start < end && /\s/.test(text[start]!)) {
    start += 1;
  }
  while (start < end && /\s/.test(text[end - 1]!)) {
    end -= 1;
  }
  const [open, close] = [before.trimStart(), after.trimEnd()];
  if (open !== '' && text.startsWith(open, start)) {
    start += open.length;
  }
  if (close !== '' && text.slice(start, end).endsWith(close)) {
    end -= close.length;
  }
  return { ...place, start, end };
}

/** The words that took the place of the comment's words in a line, by the words that stayed. */
function changedWords({ comment, at, now, project }: Search, paragraph: number): WordsPlace[] {
  const { text, notes } = now[paragraph]!;
  const hunks = alignWords(at.text, text);
  const start = startNow(hunks, at.start);
  if (comment.footnote && !project.settings.text.removeFootnotes) {
    return notes.map((note) => ({
      paragraph,
      text,
      start: start < note.at ? start : nearestWord(text.slice(0, note.at)),
      end: note.at,
    }));
  }
  const around = project.settings.text.removeComments
    ? undefined
    : writtenAround(comment, project.format);
  // A change that runs over the end of the words has no place for that end, so all it puts in counts.
  const over = hunks.find((hunk) => hunk.start < at.end && at.end < hunk.end);
  const end = Math.max(start, over?.nowEnd ?? nowAt(hunks, at.end));
  const place = { paragraph, text, start, end };
  return [trimmed(place, around?.before, around?.after)];
}

/** The places of words that a person changed where they moved. */
function editedPlaces(search: Search): Found {
  const { comment, at, open, taken, now, project, isWhole, isInPlace } = search;
  const words = at.text.slice(at.start, at.end);
  const changed = open.flatMap((text, paragraph) =>
    text === '' ? [] : changedWords(search, paragraph),
  );
  const free = outside(changed, taken).filter(({ start, end }) => start < end);
  const isShared = ({ text, start, end }: WordsPlace) => shareWord(words, text.slice(start, end));
  // A paragraph that a person edited in its place has the words that took the place of the old ones.
  const isEdited = (place: WordsPlace) =>
    isInPlace(at.paragraph, place.paragraph) && shareWord(at.text, place.text);
  const places = writtenPlaces(comment, free, now, project).filter(
    (place) => place.isOwn || isBetweenWords(at, place) || isShared(place) || isEdited(place),
  );
  const own = places.filter(({ isOwn }) => isOwn);
  const between = places.filter((place) => isBetweenWords(at, place));
  const edited = places.filter(isEdited);
  const [sure] = [own, between, edited].find(({ length }) => length === 1) ?? [];
  if (sure !== undefined) {
    return { sure: { place: sure, sign: SIGN.edited }, places: [] };
  }
  return { places: isWhole ? [] : places };
}

/**
 * Whether the text around two places proves that they are one. An end of the paragraph is a side of
 * the words only where no other open line holds them.
 *
 * @param open - The text of each line that is new or changed, and `''` for each other one.
 */
export const isProven = (was: WordsPlace, now: WordsPlace, open: readonly string[]): boolean =>
  PROOFS.some((isOne) => isOne(was, now)) ||
  (isAtSameEnd(was, now) && !isElsewhere(was, now, open));

/** Where the words of a comment can be, which its old place no longer has. */
export function placesOf(search: Search): Found {
  const { comment, at, olds, open, taken, now, project } = search;
  const like = [
    at,
    ...placesLike(at, olds).filter(
      (each) => each.paragraph !== at.paragraph || each.start !== at.start,
    ),
  ];
  const free = writtenPlaces(comment, outside(placesLike(at, open), taken), now, project);
  if (free.length === 0) {
    return editedPlaces(search);
  }
  const own = free.filter(({ isOwn }) => isOwn);
  if (own.length === 1) {
    return { sure: { place: own[0]!, sign: SIGN.own }, places: [] };
  }
  const { isSure, places } = wentTo(at, like, free, PROOFS);
  const place = isSure
    ? places.find(
        (each) =>
          isProven(at, each, open) ||
          (search.isInPlace(at.paragraph, each.paragraph) && !isElsewhere(at, each, open)),
      )
    : undefined;
  if (place !== undefined) {
    return { sure: { place, sign: SIGN.words }, places: [] };
  }
  return places.length === 0 ? editedPlaces(search) : { places };
}

/** The place of the same words in a line that reads the same, where a link can take it. */
export function samePlace(
  {
    comment,
    at,
    now,
    taken,
    project,
  }: Pick<Search, 'comment' | 'at' | 'now' | 'taken' | 'project'>,
  paragraph: number,
): CommentSpot | undefined {
  const place = { ...at, paragraph };
  return taken.some((each) => isOver(each, place))
    ? undefined
    : writtenPlaces(comment, [place], now, project)[0];
}
