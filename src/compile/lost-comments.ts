/**
 * Where each comment of a change set's texts goes. All of them settle together, since a place that one
 * takes is no place for another. What the files show settles first, and then what a person says.
 */
import { commentText } from '../document/document.ts';
import type { Comment } from '../document/document.ts';
import { NO_PLACE } from '../markdown/followed-links.ts';
import { isBesideSame, isOver, outside, placesLike } from '../markdown/words-moved.ts';
import type { WordsPlace } from '../markdown/words-moved.ts';
import type { ChangeSet } from './change-set.ts';
import { isElsewhere, isProven, placesOf, samePlace, SIGN } from './comment-places.ts';
import type { CommentSpot, Search } from './comment-places.ts';
import { commentTexts, holderName, newFileLines } from './comment-texts.ts';
import type { CommentTexts, HeldLine, Settling, TextBefore } from './comment-texts.ts';
import { inPlace, pairedLines } from './line-pairs.ts';

/** Where a person says that a comment goes. */
export interface CommentAnswer {
  /** The binder ID of the item that holds the comment. */
  item: string;
  /** The comment's ID. */
  id: string;
  /** Which stretch of its words it is, from 0. */
  nth: number;
  /** The place that it goes to, by its name in `UnsureComment`, or `NO_PLACE` where it goes out. */
  place: string;
}

/** A place that a comment can go to, with what names it in each run of the uncompile. */
interface CommentTarget extends CommentSpot {
  spot: string;
}

/** A stretch of the words of a comment. A link has one in each paragraph that it runs over. */
export interface CommentStretch {
  comment: Comment;
  /** The item that holds it. */
  from: TextBefore;
  /** Which stretch of the comment's words it is, from 0. */
  nth: number;
  /** The words that it was on, in the old lines. */
  at: WordsPlace;
  /** Where its link is in the new lines, if it has one there. */
  stand?: WordsPlace;
  /** Where it goes. None where it stays as it is, or where it has no place. */
  to?: CommentSpot;
  /** The places that a person picks one of. */
  asks?: CommentTarget[];
  /** What holds the places before any answer, so that the question keeps its ID. */
  holders?: Set<string>;
  /** Whether the person says that it goes to none of the places. */
  isLeftOut?: boolean;
}

/** The comments of a change set, each with where it goes. */
export interface SettledComments {
  stretches: CommentStretch[];
  texts: CommentTexts;
}

/** The words of a stretch. */
export const wordsOf = ({ text, start, end }: WordsPlace): string => text.slice(start, end);

/** Whether two places start at one spot of one line. */
const startsAt = (one: WordsPlace, other: WordsPlace) =>
  one.paragraph === other.paragraph && one.start === other.start;

/** The links of some lines, each with the comment that it goes to, if it goes to one. */
const linksIn = (lines: readonly HeldLine[]) =>
  lines.flatMap(({ text, links, holder }, paragraph) =>
    links.map(({ start, end, link }) => ({
      place: { paragraph, text, start, end },
      holder,
      id: link.kind === 'comment' ? link.id : undefined,
    })),
  );
type LineLink = ReturnType<typeof linksIn>[number];

/** Names a comment in its item, since two items can hold one ID. */
const keyOf = (item: string, id: string | undefined) => JSON.stringify([item, id]);

/** The link of each stretch in the new lines: on the same line, on the same words, or in order. */
function standing(stretches: readonly CommentStretch[], links: readonly WordsPlace[]): void {
  const free = new Set(links);
  const signs = [
    (at: WordsPlace, each: WordsPlace) => at.text === each.text && at.start === each.start,
    (at: WordsPlace, each: WordsPlace) => wordsOf(at) === wordsOf(each),
    () => true,
  ];
  for (const isOne of signs) {
    for (const stretch of stretches) {
      const found =
        stretch.stand === undefined && [...free].find((each) => isOne(stretch.at, each));
      if (found) {
        stretch.stand = found;
        free.delete(found);
      }
    }
  }
}

/** The stretches of each comment of the old texts, each with its link in the new ones. */
function stretchesOf({ before, old, now }: CommentTexts): CommentStretch[] {
  const was = Map.groupBy(linksIn(old), ({ holder, id }) => keyOf(holder, id));
  const owned = new Set(
    before.flatMap(({ item, document }) => document.comments.map(({ id }) => keyOf(item, id))),
  );
  // A link in a text that did not hold its comment came there with the words of its footnote.
  const isCame = ({ holder, id }: LineLink) => !owned.has(keyOf(holder, id));
  const own = Map.groupBy(linksIn(now), (each) =>
    isCame(each) ? `${each.id}` : keyOf(each.holder, each.id),
  );
  return before.flatMap((from) =>
    from.document.comments.flatMap((comment) => {
      const { id } = comment;
      const key = keyOf(from.item, id);
      const stretches = (was.get(key) ?? []).map(({ place }, nth): CommentStretch => ({
        comment,
        from,
        nth,
        at: place,
      }));
      const others = own.get(id) ?? [];
      standing(
        stretches,
        [...(own.get(key) ?? []), ...others].map(({ place }) => place),
      );
      if (stretches.some(({ stand }) => others.some(({ place }) => place === stand))) {
        // Two items can hold one ID, and the link is of the first.
        own.delete(id);
      }
      return stretches;
    }),
  );
}

/** The new lines, with those that stand as they were apart from the open ones. */
interface OpenLines {
  pairs: ReadonlyMap<number, number>;
  /** The text of each old line with no line now, and `''` for each other one. */
  olds: string[];
  /** The text of each new line with no old one, and `''` for each other one. */
  open: string[];
}

/** The lines that stand whole now, and the open ones. */
function openLines({ old, now }: CommentTexts, stretches: readonly CommentStretch[]): OpenLines {
  const known = new Map<number, number>();
  for (const { at, stand } of stretches) {
    if (stand?.text === at.text && stand.start === at.start) {
      known.set(at.paragraph, stand.paragraph);
    }
  }
  const pairs = pairedLines(old, now, known);
  const paired = new Set(pairs.values());
  return {
    pairs,
    olds: old.map(({ text }, at) => (pairs.has(at) ? '' : text)),
    open: now.map(({ text }, at) => (paired.has(at) ? '' : text)),
  };
}

/** A sure place for a stretch, with what shows it. */
interface Claim {
  stretch: CommentStretch;
  place: CommentSpot;
  sign: number;
}

/** The claims with the surest sign, without those of two comments on one place. */
function surest(claims: readonly Claim[]): { made: Claim[]; apart: Claim[] } {
  const sign = Math.min(...claims.map((each) => each.sign));
  const first = claims.filter((each) => each.sign === sign);
  const clash = (one: Claim) =>
    first.some((other) => other !== one && isOver(one.place, other.place));
  return { made: first.filter((each) => !clash(each)), apart: first.filter(clash) };
}

/**
 * The stretch's place in the line that its whole paragraph is now. A footnote whose link is there
 * already takes the words that it had.
 */
function lineClaim(
  stretch: CommentStretch,
  search: Omit<Search, 'comment' | 'at' | 'isWhole'>,
  pairs: OpenLines['pairs'],
): Claim[] {
  const { at, stand, comment } = stretch;
  const paragraph = pairs.get(at.paragraph);
  if (paragraph === undefined) {
    return [];
  }
  const place: CommentSpot | undefined =
    stand?.paragraph === paragraph && stand.end === at.end
      ? { ...at, paragraph }
      : samePlace({ ...search, comment, at }, paragraph);
  // A footnote that says something else there can be a new one, and the old one elsewhere.
  const says = commentText(comment);
  const canBeNew =
    stand !== undefined || search.now.some(({ notes }) => notes.some(({ text }) => text === says));
  const isOther = place?.note !== undefined && !place.isOwn && canBeNew;
  return place === undefined || isOther ? [] : [{ stretch, place, sign: SIGN.line }];
}

/**
 * The words that a footnote was on, where they stand whole before its marker still. The marker alone
 * shows one word, though the footnote was on more.
 */
function wordsBefore({ at, stand, comment }: CommentStretch): WordsPlace | undefined {
  if (stand === undefined || comment.footnote !== true) {
    return undefined;
  }
  const { text, end, paragraph } = stand;
  return placesLike(at, [text])
    .map((place) => ({ ...place, paragraph }))
    .find((place) => place.end === end);
}

/** The names of the places of the new lines, each the same in every run on the same files. */
function spotsIn(now: readonly HeldLine[], set: ChangeSet, input: Settling) {
  const names = new Map(set.newFiles.map(({ file, targetFile }) => [file, targetFile]));
  for (const { holder } of now) {
    names.set(holder, names.get(holder) ?? holderName(holder, set, input));
  }
  const seen = new Map<string, number>();
  const lines = now.map(({ holder, text }) => {
    const name = JSON.stringify([names.get(holder), text]);
    const nth = seen.get(name) ?? 0;
    seen.set(name, nth + 1);
    return [name, nth];
  });
  return ({ paragraph, start, end }: WordsPlace) =>
    JSON.stringify([...lines[paragraph]!, start, end]);
}

/**
 * Whether a link stands in the paragraph that held its words, which a person edited in its place. Where
 * more paragraphs are there than before, only the words, or a word beside them, show which it is.
 */
const editedAt =
  (placeOf: ReturnType<typeof inPlace>, open: readonly string[]) =>
  (at: WordsPlace, stand: WordsPlace): boolean => {
    const how = placeOf(at.paragraph, stand.paragraph);
    const isBeside = isBesideSame(at, stand);
    const isShown = how === 'one' || isBeside || wordsOf(at) === wordsOf(stand);
    return how !== undefined && isShown && (isBeside || !isElsewhere(at, stand, open));
  };

/** Settles each stretch by what the texts show, and gives those that wait their places. */
function settledBy(
  texts: CommentTexts,
  project: Search['project'],
  spotOf: (place: WordsPlace) => string,
): CommentStretch[] {
  // A footnote of the text that was there before is no linked one that came.
  const notes = new Set(texts.old.flatMap((each) => each.notes.map(({ text }) => text)));
  const now = texts.now.map((each) => ({
    ...each,
    notes: each.notes.filter(({ text }) => !notes.has(text)),
  }));
  const stretches = stretchesOf(texts);
  const { pairs, olds, open } = openLines(texts, stretches);
  const links = linksIn(now);
  const others = links
    .map(({ place }) => place)
    .filter((place) => !stretches.some(({ stand }) => stand && startsAt(stand, place)));
  const placeOf = inPlace(texts.old, texts.now, pairs);
  const isEdited = editedAt(placeOf, open);
  // An edit can leave the link on words of another paragraph. That place is sure where the words around
  // it prove it, or where the paragraph is the old one, edited in its place.
  // The marker of a footnote shows where it is.
  const isMarked = !project.settings.text.removeFootnotes;
  const isMoved = ({ at, stand, from, comment }: CommentStretch) =>
    stand !== undefined &&
    !(isMarked && comment.footnote) &&
    !from.isWhole &&
    !pairs.has(at.paragraph) &&
    stand.text !== at.text &&
    (open.includes(at.text) || !(isProven(at, stand, open) || isEdited(at, stand)));
  const isInPlace = (from: number, to: number) => placeOf(from, to) !== undefined;
  const search = { olds, now, open, project, isInPlace };
  const claims = stretches.flatMap((each) => lineClaim(each, { ...search, taken: others }, pairs));
  const taken = [...others];
  const settled = new Set<CommentStretch>();
  const take = ({ stretch, place }: Claim) => {
    const { stand } = stretch;
    if (stand === undefined || !startsAt(stand, place) || stand.end !== place.end) {
      stretch.to = place;
    }
    settled.add(stretch);
    taken.push(place);
  };
  claims.forEach(take);
  for (const stretch of stretches) {
    const { stand } = stretch;
    if (!settled.has(stretch) && stand !== undefined && !isMoved(stretch)) {
      const whole = wordsBefore(stretch);
      const isFree = !links.some(
        ({ place }) => whole && isOver(place, whole) && place.end !== whole.end,
      );
      take({ stretch, place: whole !== undefined && isFree ? whole : stand, sign: SIGN.line });
    }
  }
  const apart = new Set<CommentStretch>();
  for (;;) {
    const waiting = stretches.filter((each) => !settled.has(each));
    const found = waiting.map((stretch) => ({
      stretch,
      ...placesOf({
        ...search,
        comment: stretch.comment,
        at: stretch.at,
        isWhole: stretch.from.isWhole,
        taken,
      }),
    }));
    const sure = found.flatMap(({ stretch, sure: one }) =>
      one === undefined || apart.has(stretch) ? [] : [{ stretch, ...one }],
    );
    const { made, apart: clashing } = surest(sure);
    clashing.forEach(({ stretch }) => apart.add(stretch));
    if (made.length > 0 || clashing.length > 0) {
      made.forEach(take);
      continue;
    }
    for (const { stretch, sure: one, places } of found) {
      const asks = one === undefined ? places : [one.place];
      if (asks.length > 0) {
        stretch.asks = asks.map((place) => ({ ...place, spot: spotOf(place) }));
        stretch.holders = new Set(asks.map(({ paragraph }) => now[paragraph]!.holder));
      }
    }
    return stretches;
  }
}

/** Puts each answer of the person in the stretch that it is about. A place is only for one comment. */
function withAnswers(
  stretches: readonly CommentStretch[],
  answers: readonly CommentAnswer[],
): void {
  const taken: WordsPlace[] = [];
  for (const { item, id, nth, place } of answers) {
    const stretch = stretches.find(
      (each) => each.from.item === item && each.comment.id === id && each.nth === nth,
    );
    const to = outside(stretch?.asks ?? [], taken).find(({ spot }) => spot === place);
    if (stretch?.asks === undefined || (to === undefined && place !== NO_PLACE)) {
      continue;
    }
    delete stretch.asks;
    if (to === undefined) {
      stretch.isLeftOut = true;
    } else {
      stretch.to = to;
      taken.push(to);
    }
  }
  for (const stretch of stretches) {
    if (stretch.asks !== undefined) {
      stretch.asks = outside(stretch.asks, taken);
    }
  }
}

/** Whether a stretch has its link where its whole paragraph is now, or needs no other place. */
const isInPlace = ({ at, stand, to }: CommentStretch) =>
  to === undefined && stand !== undefined && stand.text === at.text;

/** Each comment of the change set's texts, with where it goes. */
export async function settledComments(set: ChangeSet, input: Settling): Promise<SettledComments> {
  const texts = await commentTexts(set, input);
  const settled = (all: CommentTexts) =>
    settledBy(all, input.project, spotsIn(all.now, set, input));
  let found = { texts, stretches: settled(texts) };
  // The trial of the new files is only for a comment that can go into one.
  if (!found.stretches.every(isInPlace)) {
    const files = await newFileLines(set, input);
    if (files.length > 0) {
      const all = { ...texts, now: [...texts.now, ...files] };
      found = { texts: all, stretches: settled(all) };
    }
  }
  withAnswers(found.stretches, input.commentAnswers ?? []);
  return found;
}
