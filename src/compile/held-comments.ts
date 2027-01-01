/**
 * The parts of a change set that stay out for a comment. No place changes where a person has yet to say
 * where a comment goes, or where the change that can hold its words stays out.
 */
import { commentText } from '../document/document.ts';
import { placeInWords, placesLike } from '../markdown/words-moved.ts';
import { indexBinder } from '../project/project.ts';
import type { ChangeSet } from './change-set.ts';
import type { UnsureComment } from './comment-changes.ts';
import { holderName, pickedTies } from './comment-texts.ts';
import type { Settling, TextBefore } from './comment-texts.ts';
import { settledComments, wordsOf } from './lost-comments.ts';
import type { CommentStretch, SettledComments } from './lost-comments.ts';
import type { NoMapBack } from './no-map-back.ts';
import { fileKey, itemKey, sectionKey, sidesOf } from './other-halves.ts';
import type { PartTexts } from './other-halves.ts';

/** The parts to hold out of the project, and the comments that the person has to place. */
export interface HeldComments {
  held: Map<string, NoMapBack[]>;
  unsure: UnsureComment[];
}

/** The key of the part of a change set that a comment leaves. */
function leftKey({ item, file, isWhole }: TextBefore, { gone, sections }: ChangeSet): string {
  if (isWhole && gone.some(({ items }) => items.includes(item))) {
    return fileKey(file);
  }
  return isWhole && sections.some((each) => each.item === item)
    ? sectionKey(file)
    : itemKey('text', item);
}

/** Gives the keys of the parts that hold a place, by what holds it. */
function keysIn(set: ChangeSet, input: Settling, parts: ReturnType<typeof sidesOf>['parts']) {
  const { byId } = indexBinder(input.project.project.binder);
  const { replaces } = pickedTies(set, input);
  return (holder: string): string[] => {
    const document = set.documents.findIndex(({ item }) => item.id === holder);
    if (document !== -1) {
      return parts.find((part) => part.document === document)!.keys;
    }
    const replaced = replaces.find((each) => each.document.item.id === holder)?.item;
    const item = replaced ?? (byId.has(holder) ? holder : undefined);
    return [item === undefined ? fileKey(holder) : itemKey('text', item)];
  };
}

/** A comment that the person has to place, as the change set gives it. */
function unsureOf(
  { comment, nth, from, at, asks, holders }: CommentStretch,
  { texts: { now } }: SettledComments,
  set: ChangeSet,
  input: Settling,
): UnsureComment {
  const { byId } = indexBinder(input.project.project.binder);
  return {
    file: from.file,
    item: from.item,
    id: comment.id,
    nth,
    text: commentText(comment),
    words: wordsOf(at),
    isFootnote: comment.footnote === true,
    isWhole: from.isWhole,
    places: asks!.map((place) => ({
      spot: place.spot,
      holder: holderName(now[place.paragraph]!.holder, set, input),
      words: placeInWords(place),
    })),
    holders: [...holders!].filter((holder) => byId.has(holder)),
  };
}

/** Whether a stretch lost its words, and nothing says where they went. */
const isLost = ({ from, stand, to, asks, isLeftOut }: CommentStretch) =>
  !from.isWhole &&
  stand === undefined &&
  to === undefined &&
  asks === undefined &&
  isLeftOut !== true;

/** The parts that stay out for the comments of the change set's texts, and those to place. */
export async function heldComments(
  set: ChangeSet,
  input: Settling,
  texts: PartTexts,
): Promise<HeldComments> {
  const settled = await settledComments(set, input);
  const held: HeldComments['held'] = new Map();
  if (settled.stretches.length === 0) {
    return { held, unsure: [] };
  }
  const { now } = settled.texts;
  const { parts, out, left } = sidesOf(set, texts);
  const keysOf = keysIn(set, input, parts);
  const holderOf = (paragraph: number) => now[paragraph]!.holder;
  const asking = settled.stretches.filter(({ asks }) => asks !== undefined);
  for (const { comment, at, from, asks } of asking) {
    const isFootnote = comment.footnote === true;
    const why: NoMapBack[] = [
      { reason: 'comment-places', comment: commentText(comment), words: wordsOf(at), isFootnote },
    ];
    const holders = new Set(asks!.map(({ paragraph }) => holderOf(paragraph)));
    for (const key of [leftKey(from, set), ...[...holders].flatMap(keysOf)]) {
      held.set(key, why);
    }
  }
  const half: NoMapBack[] = [{ reason: 'words-half' }];
  // A tie that the person leaves keeps its item as it is, as a part that stays out does.
  for (const item of texts.leftTies) {
    held.set(itemKey('text', item), half);
  }
  const stays = [...out, ...left].map(({ came }) => came.map(({ text }) => text).join(' '));
  for (const { at, from } of settled.stretches.filter(isLost)) {
    if (placesLike(at, stays).length > 0) {
      held.set(leftKey(from, set), half);
    }
  }
  const moves = settled.stretches.flatMap(({ from, to, stand }) => {
    const place = to ?? stand;
    const holder = place && holderOf(place.paragraph);
    return holder === undefined || holder === from.item
      ? []
      : [[leftKey(from, set), ...keysOf(holder)]];
  });
  // Where one side of a move stays out, the other does, and so on for the moves of that side.
  for (const key of held.keys()) {
    for (const each of moves.filter((keys) => keys.includes(key)).flat()) {
      if (!held.has(each)) {
        held.set(each, half);
      }
    }
  }
  // A tie waits for its own fix, and a hold for another reason would take that question away.
  const answered = new Set(input.tieAnswers?.map(({ item }) => item));
  for (const { rename } of set.ties) {
    if (!answered.has(rename.item)) {
      held.delete(itemKey('text', rename.item));
    }
  }
  return { held, unsure: asking.map((each) => unsureOf(each, settled, set, input)) };
}
