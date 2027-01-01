/**
 * The comments of a change set whose words moved. A compile writes a comment's words with no trace
 * of the comment, so the words alone show where it goes. A comment goes with its words to another
 * item, into a new document or into a new file. Where its words went from every file, it goes out,
 * as Scrivener takes out a note whose text goes.
 */
import { commentText } from '../document/document.ts';
import type { Comment, DocumentText } from '../document/document.ts';
import { newId } from '../project/files.ts';
import { placeInWords } from '../markdown/words-moved.ts';
import { textLinks } from '../rtf/text-links.ts';
import type { ChangeSet, ItemBack } from './change-set.ts';
import type { CommentMove, CommentOut, PlacedComment } from './comment-changes.ts';
import { outReason } from './comment-out.ts';
import { withCommentLinks, withoutLinksAt } from './comment-lines.ts';
import { holderFile, holderName, pickedTies } from './comment-texts.ts';
import type { HeldLine, Settling } from './comment-texts.ts';
import { settledComments, wordsOf } from './lost-comments.ts';
import type { CommentStretch, SettledComments } from './lost-comments.ts';
import { reworded } from './linked-notes.ts';
import type { PartTexts } from './other-halves.ts';

/** A stretch of a comment, with the comment that stands or comes at its place. */
interface Placed extends CommentStretch {
  /** The comment there, with the ID that it has there. */
  becomes: Comment;
}

/** The place of a stretch in the new texts: where it goes, or where its link is. */
const placeOf = ({ to, stand, isLeftOut }: CommentStretch) =>
  isLeftOut ? undefined : (to ?? stand);

/** Whether two stretches are of one comment. */
const areOne = (one: CommentStretch, other: CommentStretch) =>
  one.from.item === other.from.item && one.comment.id === other.comment.id;

/** Whether no stretch of a comment has a place, so that it goes out of an item that keeps its text. */
const isOut = (stretch: CommentStretch, all: readonly CommentStretch[]) =>
  !stretch.from.isWhole && !all.some((each) => areOne(each, stretch) && placeOf(each));

/** What holds a line, as an ID counts in it: an item of a new file, or the holder itself. */
const unitOf = ({ item, holder }: HeldLine) => item ?? holder;

/** A comment that says what the file has for it. */
async function saying(stretch: CommentStretch, { project }: Settling): Promise<Comment> {
  const { comment, to } = stretch;
  const says = to?.note?.text;
  return says === undefined || says === commentText(comment)
    ? comment
    : await reworded(project.project, comment, undefined, says);
}

/**
 * The stretches that have a place, each with the comment there. A comment is one in each item that has
 * words of it. It keeps its ID in the item that it stays in, or in the first that it goes to. Each
 * other copy, and one beside another comment with that ID, takes an ID of its own.
 */
async function withIds(
  { stretches, texts: { before, now } }: SettledComments,
  input: Settling,
): Promise<Placed[]> {
  const ids = new Map<string, string>();
  const held = new Map(
    before.flatMap(({ item, document }) =>
      document.comments.map(({ id }) => [JSON.stringify([item, id]), item]),
    ),
  );
  const unitAt = (stretch: CommentStretch) => unitOf(now[placeOf(stretch)!.paragraph]!);
  const there = stretches.filter(placeOf);
  const placed: Placed[] = [];
  for (const stretch of there) {
    const { comment, from } = stretch;
    const unit = unitAt(stretch);
    const own = there.filter((each) => areOne(each, stretch)).map(unitAt);
    const home = from.isWhole ? undefined : own.includes(from.item) ? from.item : own[0];
    const key = JSON.stringify([from.item, comment.id, unit]);
    const at = JSON.stringify([unit, comment.id]);
    if (!ids.has(key)) {
      const isFree = unit === home && (held.get(at) ?? from.item) === from.item;
      ids.set(key, isFree ? comment.id : newId());
      if (isFree) {
        held.set(at, from.item);
      }
    }
    placed.push({ ...stretch, becomes: { ...(await saying(stretch, input)), id: ids.get(key)! } });
  }
  return placed;
}

/** Whether the link of a stretch is not the one that its text has. */
const isMoved = ({ to, comment, becomes }: Placed) => to !== undefined || becomes.id !== comment.id;

/** The comments that go into the text of a holder, each with its place. */
const cameInto = (
  holder: string,
  placed: readonly Placed[],
  now: readonly HeldLine[],
): PlacedComment[] =>
  placed.filter(isMoved).flatMap((stretch) => {
    const { paragraph, start, end } = placeOf(stretch)!;
    const { cut, note } = stretch.to ?? {};
    const at = now[paragraph]!;
    const { becomes } = stretch;
    return at.holder !== holder
      ? []
      : [
          {
            line: at.line,
            start,
            end,
            id: becomes.id,
            comment: becomes,
            ...(cut ? { cut } : {}),
            ...(note ? { note } : {}),
          },
        ];
  });

/** A text with the comments that go out of it or come into it. */
function placedIn(
  holder: string,
  { stretches, texts: { before, now, after } }: SettledComments,
  placed: readonly Placed[],
): DocumentText {
  const document = after.get(holder)!;
  const came = cameInto(holder, placed, now);
  const leaves = [...placed.filter(isMoved), ...stretches.filter(({ isLeftOut }) => isLeftOut)];
  const left = leaves.flatMap(({ stand, comment }) => {
    const at = stand && now[stand.paragraph]!;
    return stand && at?.holder === holder
      ? [{ line: at.line, start: stand.start, id: comment.id }]
      : [];
  });
  const isItem = before.some(({ item }) => item === holder);
  const gone = new Set([
    ...left.map(({ id }) => id),
    ...stretches.flatMap((each) =>
      each.from.item === holder && each.stand === undefined ? [each.comment.id] : [],
    ),
  ]);
  const linked = withCommentLinks(withoutLinksAt(document, left), came);
  const links = new Set(
    linked.paragraphs.flatMap(({ content }) =>
      textLinks(content).flatMap(({ link }) => (link.kind === 'comment' ? [link.id] : [])),
    ),
  );
  const added = new Map(came.map(({ comment }) => [comment.id, comment]));
  // A new document has the comments of its own words alone.
  const kept = document.comments.filter(
    ({ id }) => !added.has(id) && (links.has(id) || (isItem && !gone.has(id))),
  );
  return { ...linked, comments: [...kept, ...added.values()] };
}

/** Each comment that goes to another item, a new document or a new file. */
function movesOf(
  set: ChangeSet,
  placed: readonly Placed[],
  now: readonly HeldLine[],
  input: Settling,
): CommentMove[] {
  return placed.flatMap((each) => {
    const { comment, from, at } = each;
    const place = placeOf(each)!;
    const { holder } = now[place.paragraph]!;
    if (holder === from.item) {
      return [];
    }
    const name = holderName(holder, set, input);
    return [
      {
        item: from.item,
        comment: commentText(comment),
        words: wordsOf(at),
        from: from.file,
        to: holderFile(holder, set, input),
        ...(name === holder ? {} : { holder: name }),
        toItem: holder,
        now: placeInWords(place),
        isFootnote: comment.footnote === true,
        isCopy: from.isWhole,
      },
    ];
  });
}

/** Each comment that goes out, once, with why. */
const outsOf = ({ stretches, texts }: SettledComments, files: PartTexts, input: Settling) =>
  stretches
    .filter((each) => each.nth === 0 && isOut(each, stretches))
    .map((stretch): CommentOut => {
      const { comment, from, at } = stretch;
      return {
        item: from.item,
        file: from.file,
        text: commentText(comment),
        words: wordsOf(at),
        isFootnote: comment.footnote === true,
        why: stretches.some((each) => areOne(each, stretch) && each.isLeftOut)
          ? 'answer'
          : outReason(comment, at, texts.now, files, input.project),
      };
    });

/** The change set with each comment on its words, wherever they went, and what goes out. */
export async function withCommentsSettled(
  set: ChangeSet,
  input: Settling,
  files: PartTexts,
): Promise<ChangeSet> {
  const settled = await settledComments(set, input);
  if (settled.stretches.length === 0) {
    return set;
  }
  const { now } = settled.texts;
  const placed = await withIds(settled, input);
  const [moves, out] = [movesOf(set, placed, now, input), outsOf(settled, files, input)];
  const inText = (holder: string) => placedIn(holder, settled, placed);
  const back = (each: ItemBack): ItemBack =>
    each.text === undefined
      ? each
      : { ...each, text: { ...each.text, document: inText(each.item) } };
  const { replaces } = pickedTies(set, input);
  const replaced = new Set(replaces.map(({ item }) => item));
  return {
    ...set,
    ...(moves.length === 0 ? {} : { commentMoves: moves }),
    ...(out.length === 0 ? {} : { commentsOut: out }),
    items: set.items.map(back),
    documents: set.documents.map((made) => ({ ...made, text: inText(made.item.id) })),
    newFiles: set.newFiles.map((each) => {
      const comments = cameInto(each.file, placed, now);
      return comments.length === 0 ? each : { ...each, comments };
    }),
    ties: set.ties.map((tie) => {
      if (!replaced.has(tie.rename.item)) {
        return { ...tie, rename: back(tie.rename) };
      }
      const { document } = tie.replace;
      const text = inText(document.item.id);
      return { ...tie, replace: { ...tie.replace, document: { ...document, text } } };
    }),
  };
}
