/**
 * The rebase of a document's edits over another version of its text, with both versions read. It reads
 * the parts of a paragraph that the other version split as the one that they were, and puts each edit
 * in the part that holds its place. It reads the paragraphs that both versions add beside each other.
 */
import type { Choose } from '../compare/document-merge.ts';
import type { Run } from '../compare/break-regions.ts';
import type { ParagraphFace } from '../compare/paragraph-faces.ts';
import { plainText } from '../compare/text-compare.ts';
import { isHeld, overAdded, overRewritten, takenBy } from './added-paragraphs.ts';
import type { BothCame, Whole } from './added-paragraphs.ts';
import { amongAdded, pastRemoved } from './added-places.ts';
import type { DocumentEdit } from './editable.ts';
import { DEFAULT_TIES, isRange, rebaseEdits, sameEdit, TIES } from './edit-rebase.ts';
import type { EditConflict, Range, Rebased, Ties } from './edit-rebase.ts';
import { isKeep, keepsOver } from './keep-rebase.ts';
import { isRewritten, linesOf, splitsIn, textOf } from './split-paragraphs.ts';
import type { Lines, Part, Split } from './split-paragraphs.ts';
import { inTable } from './edit-places.ts';
import { partOfStretch } from './edit-stretch.ts';
import { heldTogether, linkedParts } from './linked-parts.ts';
import { typedEdits } from './typed-edits.ts';
import { movedAcross, overWords } from './unsure-edits.ts';
import type { Moved } from './unsure-edits.ts';

/** The paragraphs of three versions of a document, read already: the base, ours and theirs. */
export type Sides = Record<'base' | 'ours' | 'theirs', ParagraphFace[]>;

/** Whether an edit is to a paragraph, or takes it away. */
function reaches(edit: DocumentEdit, paragraph: number): boolean {
  if ('paragraph' in edit) {
    return edit.paragraph === paragraph;
  }
  return 'count' in edit && edit.first <= paragraph && paragraph < edit.first + edit.count;
}

/**
 * Says whether ours leaves a paragraph of the base as it was: no edit of ours, `over`, reaches it, and
 * ours did not split it. It looks for the splits once, when a paragraph first needs them.
 */
export function leftAlone(
  sides: Sides,
  over: readonly DocumentEdit[],
): (paragraph: number) => boolean {
  let split: Set<number> | undefined;
  return (paragraph) => {
    if (over.some((edit) => reaches(edit, paragraph))) {
      return false;
    }
    split ??= new Set(
      splitsIn(
        linesOf(sides.base, sides.ours, sides.theirs),
        linesOf(sides.base, sides.theirs),
      ).map(({ was }) => was.paragraph),
    );
    return !split.has(paragraph);
  };
}

/** Edits to the words of a paragraph, over its split: each goes in the part that holds its place. */
function overSplit(
  { was, beside, parts }: Split,
  edits: readonly Range[],
  over: DocumentEdit,
): Moved {
  const now = { ...was, text: parts.flatMap(textOf) };
  const mates = typedEdits({ kind: 'changed', was, now }, beside);
  const made = overWords(edits, mates, plainText(was.text));
  const result: Moved = {
    edits: [],
    conflicts: made.conflicts.map((each) => ({ ...each, over })),
  };
  const starts = parts.map((_, at) => plainText(parts.slice(0, at).flatMap(textOf)).length);
  const cuts = starts.slice(1).map((start) => ({ start, end: start }));
  const ranges = made.edits.map(({ to }) => to).filter(isRange);
  for (const [index, edit] of ranges.entries()) {
    const { from } = made.edits[index]!;
    const at = parts.findIndex(
      (part, place) =>
        starts[place]! <= edit.start && edit.end <= starts[place]! + plainText(part.text).length,
    );
    if (at < 0 || movedAcross(edit, ranges, cuts, plainText(now.text))) {
      result.conflicts.push({ reason: 'words', edit: from, over });
      continue;
    }
    const [{ place }, start] = [parts[at]!, starts[at]!];
    result.edits.push({
      from,
      to: { ...edit, paragraph: place, start: edit.start - start, end: edit.end - start },
    });
  }
  return result;
}

/** Whether an edit adds paragraphs, and takes none away. */
const isAdding = (edit: DocumentEdit): edit is Whole =>
  edit.kind === 'paragraphs' && edit.count === 0;

/** Whether an edit puts other paragraphs in place of those on both sides of a place. */
const isAnewAround = (edit: DocumentEdit, place: number): edit is Whole =>
  edit.kind === 'paragraphs' && edit.first < place && place < edit.first + edit.count;

/**
 * The place in ours of paragraphs that theirs adds beside one that ours split: before its first part
 * or after its last one, never between two. None where ours split neither paragraph beside them.
 */
function besideSplit({ first }: Whole, splits: readonly Split[], ties: Ties): number | undefined {
  if (ties === 'after') {
    return splits.find(({ was }) => was.paragraph === first)?.parts[0]!.place;
  }
  const last = splits.find(({ was }) => was.paragraph === first - 1)?.parts.at(-1)!.place;
  return last === undefined ? undefined : last + 1;
}

/** The place in ours of paragraphs that theirs adds, beside what they go on there. */
function placeBeside(
  edit: Whole,
  sides: Sides,
  lines: Lines,
  over: readonly DocumentEdit[],
  ties: Ties,
): number {
  const [to, from] = TIES.map((side) =>
    rebaseEdits([edit], over, side)
      .edits.filter(isAdding)
      .map(({ first }) => first),
  );
  return amongAdded(edit, sides, lines, { from: from![0]!, to: to![0]! }, ties);
}

/** Paragraphs that theirs adds, at their place in ours. */
function placedIn(
  edit: Whole,
  sides: Sides,
  { lines, splits }: { lines: Lines; splits: readonly Split[] },
  over: readonly DocumentEdit[],
  ties: Ties,
): Whole {
  const first = besideSplit(edit, splits, ties) ?? placeBeside(edit, sides, lines, over, ties);
  return { ...pastRemoved(edit, sides.base, over), first };
}

/**
 * Edits with the paragraphs that they add at one place in their order in theirs. Each goes in before
 * what is at its place, so the last of them goes in first.
 */
function inTurn(edits: readonly DocumentEdit[]): DocumentEdit[] {
  const adding = edits.filter(isAdding);
  return edits.map((edit) => (isAdding(edit) ? adding.pop()! : edit));
}

/** Whether theirs split a paragraph as ours did, into the very same parts. */
function hasParts({ ours, theirs }: Sides, parts: readonly Part[]): boolean {
  const first = parts[0]!.place;
  return theirs.some((_, from) =>
    parts.every(({ place }) => ours[place]!.whole === theirs[from + place - first]?.whole),
  );
}

/**
 * Paragraphs that theirs adds between two that ours put others in place of: a conflict, as no place of
 * ours is theirs. With a choice of both, they go in after what ours has there. None for any other edit.
 */
function amongAnew(
  edit: DocumentEdit,
  over: readonly DocumentEdit[],
  choose: Choose,
  ties: Ties,
): Rebased | undefined {
  const around =
    isAdding(edit) && over.find((each): each is Whole => isAnewAround(each, edit.first));
  if (!around) {
    return undefined;
  }
  const conflict: EditConflict = { reason: 'paragraphs', edit, over: around };
  return choose(conflict) === 'both'
    ? rebaseEdits([{ ...edit, first: around.first + around.count }], over, ties)
    : { edits: [], conflicts: [conflict] };
}

/** The paragraphs of an edit outside any table, each run of them where it goes beside the table. */
function besideTable(edit: Whole): Whole[] {
  const { paragraphs } = edit.stretch;
  const runs: Whole[] = [];
  for (let from = 0; from < paragraphs.length; from += 1) {
    let to = from;
    while (paragraphs[to] && !inTable(paragraphs[to]!)) {
      to += 1;
    }
    if (to > from) {
      const stretch = partOfStretch(edit.stretch, from, to - from);
      runs.push({ ...edit, first: edit.first + (from === 0 ? 0 : edit.count), count: 0, stretch });
      from = to;
    }
  }
  return runs;
}

/**
 * What a choice of both makes of an edit that takes paragraphs away, or puts others in their place,
 * where ours took away or changed some of them: what theirs puts there goes in, and each paragraph that
 * ours left alone goes. One that ours changed stays, as a conflict. So does a table, which goes only
 * whole.
 */
function eachOfBoth(
  edit: DocumentEdit,
  { conflicts }: Rebased,
  over: readonly DocumentEdit[],
  came: BothCame,
  choose: Choose,
): Rebased | undefined {
  const isWhole = edit.kind === 'paragraphs' || edit.kind === 'remove';
  if (!isWhole || edit.count === 0 || !conflicts.some((each) => choose(each) === 'both')) {
    return undefined;
  }
  const { first, count } = edit;
  const places = Array.from({ length: count }, (_, at) => first + at);
  const isTable = places.some((place) => came.cells.has(place));
  const after = edit.kind === 'paragraphs' ? [{ ...edit, first: first + count, count: 0 }] : [];
  const added = isTable && edit.kind === 'paragraphs' ? besideTable(edit) : after;
  const put = rebaseEdits(added, over);
  if (isTable) {
    return { edits: put.edits, conflicts };
  }
  const taken = takenBy(edit, over, came, choose);
  return {
    edits: [...taken.edits, ...put.edits],
    conflicts: [...taken.conflicts, ...put.conflicts],
  };
}

/** Edits of theirs moved on to ours, and which of them are in the result. */
export interface RebasedText extends Rebased {
  /** The edits of theirs that no conflict keeps out, as theirs made them. */
  kept: DocumentEdit[];
  /** The edits of a conflict that are a part of one that theirs made, of which the rest went in. */
  partly: DocumentEdit[];
}

/** Which edits of theirs the result has, and which parts of one it has not. `out` names more that it lacks. */
function heldBy(
  edits: readonly DocumentEdit[],
  given: readonly DocumentEdit[],
  conflicts: readonly EditConflict[],
  out: ReadonlySet<DocumentEdit>,
): Pick<RebasedText, 'kept' | 'partly'> {
  const held = new Set([...out, ...conflicts.map(({ edit }) => edit)]);
  const whole = new Set([...given, ...edits]);
  return {
    kept: edits.filter((edit) => !held.has(edit)),
    partly: [...held].filter((edit) => !whole.has(edit)),
  };
}

/** Whether an edit changes a paragraph of a run, or puts others in beside one. */
export const isIn = (edit: DocumentEdit, { from, to }: Run) =>
  ('paragraph' in edit && from <= edit.paragraph && edit.paragraph < to) ||
  ('first' in edit &&
    (edit.count === 0
      ? from <= edit.first && edit.first <= to
      : edit.first < to && from < edit.first + edit.count));

/** The edit of some that is nearest to a paragraph of a text with `length` of them. */
const nearestTo = (paragraph: number, edits: readonly DocumentEdit[], length: number) =>
  Array.from({ length }, (_, away) => ({ from: paragraph - away, to: paragraph + away + 1 }))
    .flatMap((run) => edits.find((edit) => isIn(edit, run)) ?? [])
    .at(0)!;

/** The edit of ours that puts the parts of a paragraph that it split there. */
function splitterOf(
  paragraph: number,
  over: readonly DocumentEdit[],
  length: number,
): DocumentEdit {
  const mate = over.find((edit) => isRange(edit) && edit.paragraph === paragraph);
  const isBeside = (edit: DocumentEdit) =>
    edit.kind === 'paragraphs' &&
    edit.first <= paragraph + 1 &&
    paragraph <= edit.first + edit.count;
  return mate ?? over.find(isBeside) ?? nearestTo(paragraph, over, length);
}

/** The conflicts of theirs' edits in paragraphs that stay apart, each over another edit of ours there. */
const heldApart = (
  edits: readonly DocumentEdit[],
  over: readonly DocumentEdit[],
  apart: readonly Run[],
): EditConflict[] =>
  edits.flatMap((edit) => {
    const mates = apart
      .filter((run) => isIn(edit, run))
      .flatMap((run) => over.find((each) => isIn(each, run) && !sameEdit(edit, each)) ?? []);
    return mates.slice(0, 1).map((mate) => ({ reason: 'words' as const, edit, over: mate }));
  });

/** The paragraphs of the base that a side wrote anew. */
const rewrittenIn = (lines: ReturnType<typeof linesOf>) =>
  new Set(
    lines.flatMap((line) =>
      line.kind === 'changed' && isRewritten(line) ? [line.was.paragraph] : [],
    ),
  );

/**
 * Moves edits that theirs made on to ours, as `rebaseEdits` does, with `over` the edits that ours
 * made. An edit to the words of a paragraph that ours split goes in the part that holds its place. A
 * paragraph that both add at one place is in ours already, and one that each adds with words of its
 * own is a conflict, unless `choose` settles it. Any other never goes between the parts of a split one.
 * In the paragraphs that `apart` names, each edit is a conflict where ours has one there too.
 */
export function rebaseOverText(
  sides: Sides,
  given: readonly DocumentEdit[],
  over: readonly DocumentEdit[],
  {
    ties = DEFAULT_TIES,
    choose = () => undefined,
    apart = [],
  }: { ties?: Ties | undefined; choose?: Choose; apart?: readonly Run[] | undefined } = {},
): RebasedText {
  const lines = linesOf(sides.base, sides.ours, sides.theirs);
  const others = linesOf(sides.base, sides.theirs);
  const splits = splitsIn(lines, others);
  const held = heldApart(given, over, apart);
  const free = given.filter((edit) => !held.some((conflict) => conflict.edit === edit));
  const { came, edits, linked, pieces } = linkedParts(sides, { lines, others, splits }, free);
  const result: Moved = { edits: [], conflicts: held };
  const take = (made: Moved) => {
    result.edits.push(...made.edits);
    result.conflicts.push(...made.conflicts);
  };
  const takeFrom = (from: DocumentEdit, made: Rebased) =>
    take({ ...made, edits: made.edits.map((to) => ({ from, to })) });
  // Where only ours split a paragraph, what it took is in another part, so no edit of ours says it.
  const own = splits.filter(({ parts }) => !hasParts(sides, parts));
  const isSplit = (edit: DocumentEdit) =>
    isRange(edit) && own.some(({ was }) => was.paragraph === edit.paragraph);
  const isThere = (edit: DocumentEdit) =>
    isAdding(edit)
      ? isHeld(edit, came, pieces.get(edit))
      : !isSplit(edit) && over.some((other) => sameEdit(edit, other));
  const left = edits.filter((edit) => !isKeep(edit) && !isThere(edit));
  const rewritten = rewrittenIn(others);
  const settled = new Set<number>();
  const out = new Set<DocumentEdit>();
  for (const [paragraph, words] of Map.groupBy(left.filter(isRange), (edit) => edit.paragraph)) {
    const instead = rewritten.has(paragraph) && overRewritten(words, paragraph, over, came, choose);
    if (instead) {
      // One conflict stands for all the edits that write the paragraph over.
      instead.conflicts.forEach(() => words.forEach((edit) => out.add(edit)));
      takeFrom(words[0]!, instead);
      settled.add(paragraph);
      continue;
    }
    const split = splits.find(({ was }) => was.paragraph === paragraph);
    if (split) {
      take(overSplit(split, words, splitterOf(paragraph, over, sides.base.length)));
    } else {
      take(overWords(words, over, plainText(sides.base[paragraph]!.read.text), ties));
    }
  }
  const isOpen = (edit: DocumentEdit) =>
    !isRange(edit) && !('paragraph' in edit && settled.has(edit.paragraph));
  for (const edit of left.filter(isOpen)) {
    const among =
      edit.kind === 'paragraphs' && overAdded(edit, over, came, choose, pieces.get(edit));
    if (among) {
      takeFrom(edit, among);
      continue;
    }
    const made = rebaseEdits([edit], over, ties);
    const instead =
      amongAnew(edit, over, choose, ties) ?? eachOfBoth(edit, made, over, came, choose);
    if (instead) {
      takeFrom(edit, instead);
      continue;
    }
    // An edit that ours made too has no place.
    const placed = isAdding(edit) && made.edits.length > 0;
    const split = { lines: others, splits };
    takeFrom(edit, placed ? { ...made, edits: [placedIn(edit, sides, split, over, ties)] } : made);
  }
  take(keepsOver(edits, over, sides.base, result));
  heldTogether(result, linked);
  // An edit in a paragraph names the paragraph as those before it leave it, so each keeps its turn.
  const turn = new Map(edits.map((edit, at) => [edit, at]));
  const moved = result.edits
    .toSorted((one, other) => turn.get(one.from)! - turn.get(other.from)!)
    .map(({ to }) => to);
  const { conflicts } = result;
  return { conflicts, edits: inTurn(moved), ...heldBy(edits, given, conflicts, out) };
}
