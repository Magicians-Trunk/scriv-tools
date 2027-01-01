/**
 * The paragraphs that two versions of a document both add at one place. One that both add is there
 * once. One that each has with words of its own is a conflict, as a merge can not know which one is
 * right. Any other goes in beside those of the other version.
 */
import { areAlike } from '../compare/align.ts';
import { matches } from '../compare/diff.ts';
import type { Choose } from '../compare/document-merge.ts';
import type { ParagraphFace } from '../compare/paragraph-faces.ts';
import { plainText } from '../compare/text-compare.ts';
import { cutsNote, inTable } from './edit-places.ts';
import type { DocumentEdit } from './editable.ts';
import { rebaseEdits } from './edit-rebase.ts';
import type { EditConflict, Rebased } from './edit-rebase.ts';
import { partOfStretch } from './edit-stretch.ts';
import { isBlank, isGap, isRewritten, partsFrom, textOf } from './split-paragraphs.ts';
import type { Lines, Part, Split } from './split-paragraphs.ts';

/** An edit that puts whole paragraphs in. */
export type Whole = Extract<DocumentEdit, { kind: 'paragraphs' }>;

/** A paragraph that one version has between two of the base's. */
interface Came {
  /** Its place in that version. */
  place: number;
  /** The place in the base that it came at. */
  at: number;
  face: ParagraphFace;
  /** Whether it is a blank paragraph of the base, which reads as any other blank one. */
  kept: boolean;
}

/**
 * The paragraphs that came at each place between the base's. Where others went there too, that is
 * each place among those. What is between the parts of a split paragraph is at no place of the base.
 * With `blanks`, a blank paragraph of the base ends no place, and counts as those that came do.
 */
function cameAt(
  faces: ParagraphFace[],
  lines: Lines,
  splits: readonly Split[],
  blanks: boolean,
): Map<number, Came[]> {
  const inSplit = (place: number) =>
    splits.some(({ parts }) => parts[0]!.place <= place && place <= parts.at(-1)!.place);
  let at = 0;
  let came: Came[] = [];
  const byPlace = new Map([[at, came]]);
  for (const line of lines) {
    const kept = blanks && isBlank(line);
    const isNew = line.kind === 'added' || isRewritten(line) || kept;
    if (isNew && 'now' in line && !inSplit(line.now.paragraph)) {
      const place = line.now.paragraph;
      came.push({ place, at, face: faces[place]!, kept });
    }
    if (line.kind === 'added') {
      continue;
    }
    at += 1;
    came = isGap(line) || isRewritten(line) || kept ? came : [];
    byPlace.set(at, came);
  }
  return byPlace;
}

/** What each version has between the base's paragraphs, and what ours took of those. */
export interface BothCame {
  /** The paragraphs that came, without and with the base's blank ones. */
  regions: Record<'ours' | 'theirs', Map<number, Came[]>>[];
  /**
   * The paragraphs of the base that ours took away, by their places, with the place in ours of each
   * that it only moved.
   */
  gone: ReadonlyMap<number, number | undefined>;
  /** The paragraphs of the base in a table, by their places. */
  cells: ReadonlySet<number>;
}

/** The paragraphs that a version took away, with where it has the very words of each now, if it does. */
function goneIn(lines: Lines): Map<number, number | undefined> {
  const added = lines.flatMap((line) =>
    line.kind === 'added' && !line.now.cell && plainText(line.now.text) !== '' ? [line.now] : [],
  );
  const came = Map.groupBy(added, ({ text }) => plainText(text));
  return new Map(
    lines.flatMap((line): [number, number | undefined][] =>
      line.kind === 'removed'
        ? [[line.was.paragraph, came.get(plainText(line.was.text))?.shift()?.paragraph]]
        : [],
    ),
  );
}

/** Reads what both versions have between the base's paragraphs. */
export const bothCame = (
  ours: { faces: ParagraphFace[]; lines: Lines; splits: readonly Split[] },
  theirs: { faces: ParagraphFace[]; lines: Lines },
): BothCame => ({
  regions: [false, true].map((blanks) => ({
    ours: cameAt(ours.faces, ours.lines, ours.splits, blanks),
    theirs: cameAt(theirs.faces, theirs.lines, [], blanks),
  })),
  gone: goneIn(ours.lines),
  cells: new Set(
    ours.lines.flatMap((line) =>
      line.kind !== 'added' && line.was.cell ? [line.was.paragraph] : [],
    ),
  ),
});

/** Whether a place in theirs is of an edit, where `own` gives the places of a piece of one. */
const isOwnPlace = (place: number, own: readonly number[] | undefined) =>
  own === undefined || own.includes(place);

/** Whether a list holds each element of another one, in order, whatever it has between them. */
function holdsEach(list: readonly Came[], each: readonly Came[]): boolean {
  let at = 0;
  for (const { face } of list) {
    at += face.whole === each[at]?.face.whole ? 1 : 0;
  }
  return at === each.length;
}

/**
 * Whether ours has every paragraph that theirs adds at a place. For a piece of an edit of theirs, `own`
 * gives the places in theirs of its paragraphs, and only those count.
 */
export const isHeld = ({ first }: Whole, { regions }: BothCame, own?: readonly number[]) =>
  regions.some(({ ours, theirs }) =>
    holdsEach(
      ours.get(first)!,
      theirs.get(first)!.filter(({ place }) => isOwnPlace(place, own)),
    ),
  );

const isText = ({ face }: Came) => plainText(face.read.text) !== '' && !face.read.cell;

const partOf = ({ place, face }: Came): Part => ({ place, text: face.read.text });

/** A paragraph that theirs adds, as ours has it: the very same one, or one with other words. */
interface Held {
  same: boolean;
  parts: Part[];
}

/** The parts of a paragraph of theirs among some of ours, where they are alike enough to be it. */
function alikeIn(paragraph: Came, ours: readonly Came[]): Part[] | undefined {
  const whole = plainText(paragraph.face.read.text);
  const others = ours.map(partOf);
  return others
    .map((part, at) =>
      partsFrom([whole], part, {
        before: others.slice(0, at).toReversed(),
        after: others.slice(at + 1),
      }),
    )
    .find((parts) => areAlike(whole, plainText(parts.flatMap(textOf))));
}

/** What ours has of each paragraph that theirs adds, by the paragraph's place among those. */
function heldOf(theirs: readonly Came[], ours: readonly Came[]): Map<number, Held> {
  const held = new Map<number, Held>();
  const whole = ({ face }: Came) => face.whole;
  let [at, from] = [0, 0];
  const between = (end: number, to: number) => {
    for (; at < end; at += 1) {
      const parts = isText(theirs[at]!) && alikeIn(theirs[at]!, ours.slice(from, to));
      if (parts) {
        held.set(at, { same: false, parts });
        from = ours.findIndex(({ place }) => place === parts.at(-1)!.place) + 1;
      }
    }
  };
  for (const { a, b, length } of matches(theirs.map(whole), ours.map(whole))) {
    between(a, b);
    for (let next = 0; next < length; next += 1) {
      held.set(a + next, { same: true, parts: [partOf(ours[b + next]!)] });
    }
    [at, from] = [a + length, b + length];
  }
  between(theirs.length, ours.length);
  return held;
}

/** The edit of ours that puts a paragraph at a place of the base: whole, or in place of another. */
const addingAt = (over: readonly DocumentEdit[], at: number) =>
  over.find(
    (edit) => edit.kind === 'paragraphs' && edit.first <= at && at <= edit.first + edit.count,
  ) ?? over.find((edit) => 'paragraph' in edit && edit.paragraph === at)!;

/**
 * What an edit takes away of the base, over the edits of ours: each paragraph that ours has yet. With a
 * choice of both, one that ours changed stays, as a conflict, and the others go, also one that ours
 * moved.
 */
export function takenBy(
  { first, count }: Pick<Whole, 'first' | 'count'>,
  over: readonly DocumentEdit[],
  { gone, cells }: BothCame,
  choose: Choose,
): Rebased {
  const left: Extract<DocumentEdit, { kind: 'remove' }>[] = [];
  const each: DocumentEdit[] = [];
  const moved: DocumentEdit[] = [];
  for (let at = first; at < first + count; at += 1) {
    const last = left.at(-1);
    if (gone.has(at)) {
      const place = gone.get(at);
      moved.push(
        ...(place === undefined ? [] : [{ kind: 'remove' as const, first: place, count: 1 }]),
      );
      continue;
    }
    each.push({ kind: 'remove', first: at, count: 1 });
    // One edit takes all that stand together, as a table goes only whole.
    if (last && last.first + last.count === at) {
      last.count += 1;
    } else {
      left.push({ kind: 'remove', first: at, count: 1 });
    }
  }
  const taken = rebaseEdits(left, over);
  const isBoth = taken.conflicts.some((conflict) => choose(conflict) === 'both');
  if (!isBoth || each.some((edit) => 'first' in edit && cells.has(edit.first))) {
    return taken;
  }
  const apart = rebaseEdits(each, over);
  return { ...apart, edits: [...apart.edits, ...moved] };
}

/**
 * An edit that adds a table, or a note across paragraphs, which goes in whole. One that ours has with
 * other words is one conflict.
 */
function overUnit(
  edit: Whole,
  theirs: readonly Came[],
  ours: readonly Came[],
  over: readonly DocumentEdit[],
  choose: Choose,
): Rebased | undefined {
  const own = ours.filter(
    ({ kept, face }) => !kept && theirs.some((each) => !each.face.read.cell === !face.read.cell),
  );
  const textIn = (came: readonly Came[]) =>
    came.map(({ face }) => plainText(face.read.text)).join(' ');
  if (!areAlike(textIn(theirs), textIn(own))) {
    return undefined;
  }
  const conflict: EditConflict = { reason: 'paragraphs', edit, over: addingAt(over, own[0]!.at) };
  return choose(conflict) === 'both' ? undefined : { edits: [], conflicts: [conflict] };
}

/**
 * The paragraphs of an edit that ours lacks, each beside its neighbors there, with what becomes of
 * those that ours has with other words. A choice of theirs goes in their place. `taken` is what the
 * edit takes away.
 */
function placedAmong(
  edit: Whole,
  held: ReadonlyMap<number, Held>,
  choices: ReadonlyMap<number, ReturnType<Choose>>,
  conflictOf: (at: number) => EditConflict,
  taken: readonly DocumentEdit[],
): Rebased {
  const { stretch } = edit;
  const made: Rebased = { edits: [], conflicts: [] };
  const runs: { place: number; from: number; count: number }[] = [];
  // Those before the first that ours has go right before it, and those after the last right after it,
  // or where the paragraphs were that they are in place of.
  const removed = taken.filter((each) => each.kind === 'remove');
  const ends = [...held.keys()];
  let place = Math.min(
    held.get(Math.min(...ends))!.parts[0]!.place,
    ...removed.map((each) => each.first),
  );
  for (const at of stretch.paragraphs.keys()) {
    const choice = choices.get(at);
    const there = held.get(at);
    if (there) {
      const [first, ...more] = there.parts;
      const after = at === Math.max(...ends) ? removed.map((each) => each.first + each.count) : [];
      place = Math.max(there.parts.at(-1)!.place + 1, ...after);
      if (choice === 'theirs') {
        const part = partOfStretch(stretch, at, 1);
        made.edits.push({ ...edit, first: first!.place, count: 1, stretch: part });
        made.edits.push(
          ...more.map((each) => ({ kind: 'remove' as const, first: each.place, count: 1 })),
        );
      } else if (!there.same && choice !== 'both') {
        made.conflicts.push(conflictOf(at));
      }
      if (choice !== 'both') {
        continue;
      }
    }
    const last = runs.at(-1);
    if (last?.place === place && last.from + last.count === at) {
      last.count += 1;
    } else {
      runs.push({ place, from: at, count: 1 });
    }
  }
  for (const { place: first, from, count } of runs) {
    made.edits.push({ ...edit, first, count: 0, stretch: partOfStretch(stretch, from, count) });
  }
  return made;
}

/** What a version has beside some paragraphs of the base, on either side of them, in order. */
const besideIn = (came: ReadonlyMap<number, Came[]>, first: number, count: number): Came[] => [
  ...new Set(Array.from({ length: count + 1 }, (_, at) => came.get(first + at)!).flat()),
];

/**
 * What becomes of an edit of theirs that adds paragraphs. None where it goes in as it is. For a piece of
 * an edit of theirs, `own` gives the places in theirs of its paragraphs.
 */
export function overAdded(
  edit: Whole,
  over: readonly DocumentEdit[],
  came: BothCame,
  choose: Choose,
  own?: readonly number[],
): Rebased | undefined {
  const isOwn = ({ at, kept, place }: Came) =>
    !kept && edit.first <= at && at <= edit.first + edit.count && isOwnPlace(place, own);
  const region = came.regions.at(-1)!;
  const theirs = region.theirs.get(edit.first)!.filter(isOwn);
  const ours = besideIn(region.ours, edit.first, edit.count);
  const { stretch } = edit;
  const { paragraphs } = stretch;
  if (theirs.length !== paragraphs.length) {
    return undefined;
  }
  if (paragraphs.some((paragraph, at) => inTable(paragraph) || cutsNote(stretch, at + 1))) {
    return overUnit(edit, theirs, ours, over, choose);
  }
  const held = heldOf(
    theirs,
    ours.filter(({ kept, face }) => !kept && !face.read.cell),
  );
  const taken = takenBy(edit, over, came, choose);
  // Both sides changed a paragraph that theirs puts another one in place of: a conflict as a whole.
  const isOver =
    taken.conflicts.length > 0 ||
    Array.from({ length: edit.count }, (_, at) => edit.first + at).some((at) => came.gone.has(at));
  if (isOver && theirs.some((paragraph, at) => isText(paragraph) && !held.has(at))) {
    return undefined;
  }
  const conflictOf = (at: number): EditConflict => ({
    reason: 'paragraphs',
    edit: { ...edit, count: 0, stretch: partOfStretch(stretch, at, 1) },
    over: addingAt(over, ours.find(({ place }) => place === held.get(at)!.parts[0]!.place)!.at),
  });
  const choices = new Map(
    [...held].flatMap(([at, { same }]) => (same ? [] : [[at, choose(conflictOf(at))] as const])),
  );
  const isIn = (at: number) => held.has(at) && choices.get(at) !== 'both';
  if (!theirs.some((paragraph, at) => isText(paragraph) && isIn(at))) {
    return undefined;
  }
  const { edits, conflicts } = placedAmong(edit, held, choices, conflictOf, taken.edits);
  return { edits: [...taken.edits, ...edits], conflicts: [...taken.conflicts, ...conflicts] };
}

/**
 * What becomes of edits of theirs that write another paragraph in place of one, where ours has that
 * new one beside it. None where ours has none.
 */
export function overRewritten(
  edits: readonly DocumentEdit[],
  paragraph: number,
  over: readonly DocumentEdit[],
  { regions }: BothCame,
  choose: Choose,
): Rebased | undefined {
  const { theirs, ours } = regions.at(-1)!;
  const own = theirs.get(paragraph)!.find(({ at, kept }) => at === paragraph && !kept);
  const others = besideIn(ours, paragraph, 1).filter(({ kept, face }) => !kept && !face.read.cell);
  const held = own && isText(own) && others.length > 0 ? heldOf([own], others).get(0) : undefined;
  if (!held) {
    return undefined;
  }
  if (held.same) {
    return rebaseEdits([{ kind: 'remove', first: paragraph, count: 1 }], over);
  }
  const { at } = others.find(({ place }) => place === held.parts[0]!.place)!;
  const conflict: EditConflict = {
    reason: 'paragraphs',
    edit: edits[0]!,
    over: addingAt(over, at),
  };
  return choose(conflict) === 'both' ? undefined : { edits: [], conflicts: [conflict] };
}
