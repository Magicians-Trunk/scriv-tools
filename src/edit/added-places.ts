/**
 * Where paragraphs that theirs adds go among those that ours added at the same place: beside the
 * block of a style, or the list, that they go on, and never inside one that they are no part of.
 */
import type { DocumentEdit } from './editable.ts';
import type { Ties } from './edit-rebase.ts';
import type { Whole } from './added-paragraphs.ts';
import type { Lines } from './split-paragraphs.ts';
import type { Sides } from './text-rebase.ts';

/** The first paragraph that theirs has at a place of the base, by its index in theirs. */
function placeInTheirs(lines: Lines, first: number): number {
  let [was, now] = [0, 0];
  for (const line of lines) {
    if (was === first) {
      break;
    }
    was += line.kind === 'added' ? 0 : 1;
    now += line.kind === 'removed' ? 0 : 1;
  }
  return now;
}

/**
 * Paragraphs that theirs adds, over the paragraphs that ours took away beside them. They stay apart
 * from what is past those where a block ended between, so a line of a block that went joins no other.
 */
export function pastRemoved(
  edit: Whole,
  base: Sides['base'],
  over: readonly DocumentEdit[],
): Whole {
  const isGone = (paragraph: number) =>
    over.some(
      (each) =>
        each.kind === 'remove' && each.first <= paragraph && paragraph < each.first + each.count,
    );
  const endsBlock = (paragraph: number) => base[paragraph]?.edge !== 'joined';
  const { first, stretch } = edit;
  const edges = { ...stretch.edges };
  for (let at = first - 1; isGone(at); at -= 1) {
    if (edges.before && endsBlock(at)) {
      edges.before = { edge: 'apart' };
    }
  }
  for (let at = first; isGone(at); at += 1) {
    if (edges.after && endsBlock(at + 1)) {
      edges.after = { edge: 'apart' };
    }
  }
  return { ...edit, stretch: { ...stretch, edges } };
}

/** Whether a paragraph goes on the block or the list of the one before it. */
const goesOn = (faces: Sides['ours'], at: number) => faces[at]?.goesOn === true;

/**
 * The place in ours of paragraphs that theirs adds, from `from`, before all that ours added there, to
 * `to`, after all of it.
 */
export function amongAdded(
  { first, stretch }: Whole,
  { ours, theirs }: Sides,
  lines: Lines,
  { from, to }: { from: number; to: number },
  ties: Ties,
): number {
  const isLast = ties === 'after';
  const start = placeInTheirs(lines, first);
  const end = start + stretch.paragraphs.length;
  const goesOnAll = (at: number, past: number) =>
    theirs.slice(at, past).every((face) => face.goesOn);
  // The end of what goes on the paragraph before them all, and the start of what the one after goes on.
  let afterFirst = from;
  while (afterFirst < to && goesOn(ours, afterFirst)) {
    afterFirst += 1;
  }
  let beforeLast = to;
  while (beforeLast > from && goesOn(ours, beforeLast)) {
    beforeLast -= 1;
  }
  if (goesOn(theirs, start)) {
    return isLast || !goesOnAll(start, end) ? afterFirst : from;
  }
  if (goesOn(theirs, end)) {
    return isLast && goesOnAll(start + 1, end) ? to : beforeLast;
  }
  // All of it in one block has no place outside the block, so the ties say the side.
  if (beforeLast === from && goesOn(ours, from)) {
    return isLast ? to : from;
  }
  return isLast ? beforeLast : afterFirst;
}
