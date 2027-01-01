/**
 * The parts of a change of theirs that go in only together, in a rebase over ours: the paragraph that
 * a move, a split or a join takes, and the paragraphs that put its words in again. Where ours changed
 * the paragraph, a conflict over one part holds back the others, and nothing else of theirs.
 */
import type { ParagraphFace } from '../compare/paragraph-faces.ts';
import { plainText } from '../compare/text-compare.ts';
import { bothCame } from './added-paragraphs.ts';
import type { BothCame, Whole } from './added-paragraphs.ts';
import type { DocumentEdit } from './editable.ts';
import { isRange } from './edit-rebase.ts';
import { isKeep } from './keep-rebase.ts';
import { partOfStretch } from './edit-stretch.ts';
import type { Lines, Split } from './split-paragraphs.ts';
import type { Sides } from './text-rebase.ts';
import type { Moved } from './unsure-edits.ts';

/** Whether an edit takes a paragraph of the base away, puts others in its place, or edits its words. */
const isOf = (edit: DocumentEdit, place: number) =>
  'paragraph' in edit
    ? edit.paragraph === place
    : 'first' in edit && edit.first <= place && place < edit.first + edit.count;

/** Two parts of one change of theirs: each a paragraph of the base, and the edits of theirs to it. */
interface Linked {
  places: [number, number];
  edits: [DocumentEdit[], DocumentEdit[]];
}

/**
 * Two parts of one change of theirs, by the paragraphs of the base that they are of. A part that theirs
 * puts in anew has no paragraph of the base, so its place is -1, and `put` is the places in theirs of
 * its paragraphs, in a row.
 */
interface Link {
  places: [number, number];
  put?: number[];
}

/** Each edit of theirs, with the places in theirs of the paragraphs that it puts in, in order. */
type Puts = [DocumentEdit, number[]][];

/** The words of a paragraph, as plain text. */
const wordsOfFace = (face: ParagraphFace) => plainText(face.read.text);

/** The words of a plain text. */
const wordsOfText = (text: string) => text.split(/\s+/u).filter((word) => word !== '');

/** Whether a plain text has every word of another, in a row. */
function holds(text: string, part: string): boolean {
  const [all, some] = [wordsOfText(text), wordsOfText(part)];
  return (
    some.length > 0 && all.some((_, at) => some.every((word, step) => all[at + step] === word))
  );
}

/** The places in theirs of the paragraphs that an edit of theirs puts in, in order. */
function putBy(edit: DocumentEdit, came: BothCame): number[] {
  if (edit.kind !== 'paragraphs') {
    return [];
  }
  const { first, count } = edit;
  return came.regions[0]!.theirs.get(first)!
    .filter(({ at }) => first <= at && at <= first + count)
    .map(({ place }) => place);
}

/**
 * An edit of theirs that puts in paragraphs, cut at a run of them: what it does before the run, the
 * run alone, and the paragraphs after it. Where the run is at its start, the others go in where the
 * paragraphs that it takes away were.
 */
function cutAt(edit: Whole, puts: readonly number[], at: number, length: number): Puts {
  const { first, count, stretch } = edit;
  const part = (from: number, size: number): Whole => ({
    ...edit,
    first: at === 0 ? first : first + count,
    count: 0,
    stretch: partOfStretch(stretch, from, size),
  });
  const taken: DocumentEdit = { kind: 'remove', first, count };
  const before: Puts =
    at > 0 ? [[{ ...edit, stretch: partOfStretch(stretch, 0, at) }, puts.slice(0, at)]] : [];
  const end = at + length;
  const rest = stretch.paragraphs.length - end;
  return [
    ...(at === 0 && count > 0 ? [[taken, []] satisfies Puts[number]] : before),
    [part(at, length), puts.slice(at, end)],
    ...(rest > 0 ? [[part(end, rest), puts.slice(end)] satisfies Puts[number]] : []),
  ];
}

/** Whether an edit puts in the paragraphs of theirs at some places, and does more. */
const isCut = (edit: DocumentEdit, places: readonly number[], put: readonly number[]) =>
  edit.kind === 'paragraphs' &&
  places.length === edit.stretch.paragraphs.length &&
  put.every((place) => places.includes(place)) &&
  (places.length > put.length || edit.count > 0);

/**
 * Theirs' edits, with each that puts in the paragraphs of a link and does more cut at them. So an edit
 * that holds them back holds back nothing else of theirs.
 */
function cutForLinks(edits: readonly DocumentEdit[], came: BothCame, links: readonly Link[]) {
  let puts: Puts = edits.map((edit) => [edit, putBy(edit, came)]);
  for (const { put = [] } of links) {
    const at = puts.findIndex(([edit, places]) => put.length > 0 && isCut(edit, places, put));
    const [edit, places] = puts[at] ?? [];
    if (edit?.kind === 'paragraphs') {
      puts = puts.toSpliced(at, 1, ...cutAt(edit, places!, places!.indexOf(put[0]!), put.length));
    }
  }
  return puts;
}

/**
 * The edits of each part of a link: those of theirs to its paragraph of the base, or for a part that
 * theirs puts in anew, the edits that put in its paragraphs and nothing else.
 */
function linkedIn(links: readonly Link[], puts: Puts): Linked[] {
  const edits = puts.map(([edit]) => edit);
  const putting = (put: readonly number[]) =>
    puts.flatMap(([edit, places]) =>
      places.length === put.length && places.every((place, at) => place === put[at]) ? [edit] : [],
    );
  const of = (place: number) => edits.filter((edit) => isOf(edit, place));
  return links.map(({ places, put }) => ({
    places,
    edits: [of(places[0]), put ? putting(put) : of(places[1])],
  }));
}

/**
 * The runs of new paragraphs of theirs, two or more in a row, that hold the words of a paragraph of the
 * base between them, each by their places in theirs: the parts of a paragraph that theirs split, and
 * put elsewhere.
 */
function splitApart(sides: Sides, others: Lines, was: string): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  for (const line of others) {
    const part = line.kind === 'added' ? wordsOfFace(sides.theirs[line.now.paragraph]!) : '';
    run = line.kind === 'added' && holds(was, part) ? [...run, line.now.paragraph] : [];
    const whole = run.map((place) => wordsOfFace(sides.theirs[place]!)).join(' ');
    if (run.length > 1 && holds(whole, was)) {
      runs.push(run);
      run = [];
    }
  }
  return runs;
}

/**
 * The new paragraphs of theirs that hold words that theirs took out of a paragraph of the base, each by
 * its place in theirs: the other parts of a paragraph that theirs split. The words that it took out are
 * those of its edits to the paragraph's text, by their places, so words that the paragraph still has
 * elsewhere are no part of it.
 */
function splitOff(sides: Sides, others: Lines, place: number, given: readonly DocumentEdit[]) {
  const was = wordsOfFace(sides.base[place]!);
  const lost = given.flatMap((edit) =>
    isRange(edit) && edit.paragraph === place ? [was.slice(edit.start, edit.end)] : [],
  );
  return others.flatMap((line) => {
    const part = line.kind === 'added' ? wordsOfFace(sides.theirs[line.now.paragraph]!) : '';
    return line.kind === 'added' && lost.some((words) => holds(words, part))
      ? [[line.now.paragraph]]
      : [];
  });
}

/**
 * The parts of theirs that only go in together, where ours changed a paragraph of the base that they
 * are of: one that theirs takes away, with the paragraphs that put its words in again, elsewhere as a
 * move or a split does, or into another paragraph as a join does. And one that theirs splits, with
 * the paragraphs that hold the words it split off. Where ours changed none of their paragraphs, each
 * goes in as it is.
 */
function linksIn(
  sides: Sides,
  { lines, others }: { lines: Lines; others: Lines },
  came: BothCame,
  given: readonly DocumentEdit[],
) {
  /** What ours has of a paragraph of the base that it did not take away. */
  const oursOf = (place: number) => {
    const [now] = lines.flatMap((each) =>
      'was' in each && 'now' in each && each.was.paragraph === place ? [each.now.paragraph] : [],
    );
    return wordsOfFace(sides.ours[now!]!);
  };
  const changed = new Set(
    lines.flatMap((line) => (line.kind === 'changed' ? [line.was.paragraph] : [])),
  );
  const links: Link[] = [];
  const isNew = (place: number, words: string) =>
    !came.gone.has(place) && !holds(wordsOfFace(sides.base[place]!), words);
  for (const line of others) {
    const was = 'was' in line ? wordsOfFace(sides.base[line.was.paragraph]!) : '';
    if (line.kind === 'changed' && !came.gone.has(line.was.paragraph)) {
      for (const put of splitOff(sides, others, line.was.paragraph, given)) {
        links.push({ places: [line.was.paragraph, -1], put });
      }
    }
    if (line.kind === 'removed' && was.trim() !== '' && !came.gone.has(line.was.paragraph)) {
      const place = line.was.paragraph;
      for (const put of splitApart(sides, others, was)) {
        links.push({ places: [place, -1], put });
      }
      for (const other of others) {
        const into = 'now' in other ? wordsOfFace(sides.theirs[other.now.paragraph]!) : '';
        if (other.kind === 'added' && holds(into, was)) {
          links.push({ places: [place, -1], put: [other.now.paragraph] });
        }
        // Where ours has the words in that paragraph already, as where the person typed over the join, none go.
        const isJoin = other.kind === 'changed' && holds(into, was);
        if (isJoin && isNew(other.was.paragraph, was) && !holds(oursOf(other.was.paragraph), was)) {
          links.push({ places: [place, other.was.paragraph] });
        }
      }
    }
  }
  return links.filter(({ places }) => places.some((place) => changed.has(place)));
}

/**
 * What both versions have between the base's paragraphs, and theirs' edits, cut where a link needs it,
 * with the edits of each link's parts. `pieces` gives each piece of a cut edit with the places in
 * theirs of the paragraphs that it puts in.
 */
export function linkedParts(
  sides: Sides,
  { lines, others, splits }: { lines: Lines; others: Lines; splits: readonly Split[] },
  given: readonly DocumentEdit[],
) {
  const came = bothCame(
    { faces: sides.ours, lines, splits },
    { faces: sides.theirs, lines: others },
  );
  const links = linksIn(sides, { lines, others }, came, given);
  const puts = cutForLinks(given, came, links);
  const pieces = new Map(puts.filter(([edit]) => !given.includes(edit)));
  return { came, edits: puts.map(([edit]) => edit), linked: linkedIn(links, puts), pieces };
}

/**
 * Keeps out each part of a change of theirs that goes in only with another part that is in conflict,
 * as a conflict over the same edit of ours, so that a choice settles both as one. A part's Keep with
 * Next is one of its edits, so it is held with the rest, in the part that is in conflict too.
 */
export function heldTogether(result: Moved, linked: readonly Linked[]) {
  /** The conflict about one part: one of its edits, or one made from them for that paragraph. */
  const conflictOf = (edits: readonly DocumentEdit[], place: number) =>
    result.conflicts.find(
      ({ edit }) =>
        edits.includes(edit) || (place >= 0 && edit.kind === 'remove' && isOf(edit, place)),
    );
  for (let changed = true; changed;) {
    changed = false;
    for (const { places, edits } of linked) {
      for (const [held, other] of [
        [0, 1],
        [1, 0],
      ] as const) {
        const conflict = conflictOf(edits[held], places[held]);
        // A part that is in a conflict of its own already goes as that conflict says.
        const others = conflictOf(edits[other], places[other]) ? [] : edits[other];
        const went = new Set(result.edits.map(({ from }) => from));
        const free = [...edits[held].filter((edit) => isKeep(edit)), ...others].filter((edit) =>
          went.has(edit),
        );
        if (conflict && free.length > 0) {
          result.edits = result.edits.filter(({ from }) => !free.includes(from));
          result.conflicts.push(...free.map((edit) => ({ ...conflict, edit })));
          changed = true;
        }
      }
    }
  }
}
