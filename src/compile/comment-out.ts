/** Why a comment goes out of the project, and what a person has to know of one that goes. */
import type { Comment } from '../document/document.ts';
import { outside, placesLike } from '../markdown/words-moved.ts';
import type { WordsPlace } from '../markdown/words-moved.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { CommentMove, CommentOut } from './comment-changes.ts';
import { writtenPlaces } from './comment-places.ts';
import type { HeldLine } from './comment-texts.ts';
import { markdownHeadings } from './heading-anchors.ts';
import type { PartTexts } from './other-halves.ts';
import { noteKind } from './reason-text.ts';

/** Why a comment goes out, by what the files have now. */
export type OutReason =
  | 'no-words'
  | 'no-marker'
  | 'note-words'
  | 'own-text'
  | 'link'
  | 'heading'
  | 'elsewhere'
  | 'answer';

/** The end of the line that names a comment that goes out, by why it goes. */
const WHY: Record<OutReason, string> = {
  'no-words': 'since no compiled file has the words',
  'no-marker': 'since no compiled file has its marker after those words',
  'note-words':
    'since the file has other words for it, and a footnote of more than one paragraph takes no change there',
  'own-text': "since the comment's own text is not beside the words as the compile writes it",
  link: 'since the words are another link now',
  heading: 'since only a heading has the words now, and a title holds no comment',
  elsewhere: 'since its words went, and the files have them only at other places',
  answer: 'as you answered',
};

/** How many places of the files have some words, and how many of them are in a heading. */
function wordsInFiles(at: WordsPlace, { files, came }: PartTexts) {
  const texts = [...[...files.values()].map(({ whole }) => whole), ...came.values()];
  const headings = texts.flatMap((text) =>
    markdownHeadings(text, true).map(({ written }) => written),
  );
  return {
    all: placesLike(at, texts).length,
    inHeadings: placesLike(at, headings).length,
  };
}

/**
 * Why a comment has no place.
 *
 * @param comment - The comment.
 * @param at - Its words, in the old lines.
 * @param now - The lines that the changes give.
 * @param files - The compiled files.
 * @param project - The project now.
 */
export function outReason(
  comment: Comment,
  at: WordsPlace,
  now: readonly HeldLine[],
  files: PartTexts,
  project: ScrivenerModel,
): OutReason {
  const places = placesLike(
    at,
    now.map(({ text }) => text),
  );
  const links = now.flatMap(({ text, links: own }, paragraph) =>
    own.map(({ start, end, link }) => ({ paragraph, text, start, end, kind: link.kind })),
  );
  const free = outside(places, links);
  const apart = outside(
    places,
    links.filter(({ kind }) => kind !== 'comment'),
  );
  if (free.length === 0 && apart.length < places.length) {
    return 'link';
  }
  if (free.length > 0 && writtenPlaces(comment, free, now, project).length === 0) {
    const hasNote = free.some(({ paragraph, end }) =>
      now[paragraph]!.notes.some((note) => note.at === end),
    );
    return comment.footnote ? (hasNote ? 'note-words' : 'no-marker') : 'own-text';
  }
  const { all, inHeadings } = wordsInFiles(at, files);
  if (free.length === 0 && inHeadings > 0 && all <= inHeadings) {
    return 'heading';
  }
  if (free.length > 0 || all > 0) {
    return 'elsewhere';
  }
  return comment.footnote ? 'no-marker' : 'no-words';
}

/** What a person has to know of a comment that goes out. `named` gives its file's name. */
export function commentOutLine(out: CommentOut, named = (file: string) => file): string {
  const { file, text, words, why } = out;
  return `${named(file)}: the ${noteKind(out)} "${text}" on the words "${words}" goes out of the project, ${WHY[why]}.`;
}

/** What a person has to know of a comment that goes to another item. `named` gives a file's name. */
export function commentMoveLine(move: CommentMove, named = (file: string) => file): string {
  const { from, to, comment, words, now, holder, isCopy } = move;
  const what = `the ${noteKind(move)} "${comment}" on the words "${words}"`;
  const where = holder === undefined ? named(to) : `${holder}, in ${named(to)}`;
  return `${named(from)}: ${isCopy ? `a copy of ${what}` : what} goes to "${now}" in ${where}.`;
}
