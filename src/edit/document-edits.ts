/**
 * The edits between two versions of a document. Where a typed edit says a change, the library
 * uses it, and tries it. A paragraph that it does not bring to the new version exactly, and any
 * change of a table's shape, goes as the paragraphs themselves. So the edits, once made, always
 * give the new version.
 */
import { lineUp } from '../compare/document-compare.ts';
import { commentGroups } from './comment-edits.ts';
import { documentFaces, paragraphFace } from '../compare/paragraph-faces.ts';
import { plainText } from '../compare/text-compare.ts';
import type { ParagraphFace } from '../compare/paragraph-faces.ts';
import type { DocumentText } from '../document/document.ts';
import type { Styles } from './edit-pieces.ts';
import { inTable, placeAfter, tableStarts } from './edit-places.ts';
import type { TablePlace } from './edit-places.ts';
import { openFrom, opensAt } from './edit-markers.ts';
import type { Open, OpenAt } from './edit-markers.ts';
import { countAlike } from './edit-lists.ts';
import { inOneStep } from './in-one-step.ts';
import { keptIn, sharedLists } from './edit-stretch.ts';
import { makeEach } from './editable.ts';
import type { DocumentEdit } from './editable.ts';
import {
  isGap,
  lineGroups,
  linePlaces,
  looksAround,
  recutBlocks,
  wholeEdit,
} from './line-edits.ts';
import type { Line, Lined } from './line-edits.ts';
import { typedEdits } from './typed-edits.ts';
import type { Paired } from './typed-edits.ts';
import { isFailedRead } from '../project/held-files.ts';
import type { PlainLook } from '../rtf/plain-look.ts';

/** Each paragraph that both versions have, by its index in each. */
const copiesIn = (lines: readonly Line[]) =>
  lines.flatMap((line) =>
    line.kind === 'added' || line.kind === 'removed'
      ? []
      : [{ was: line.was.paragraph, now: line.now.paragraph }],
  );

/** The paragraphs of two versions of a document, lined up. */
const linedUp = (
  before: ParagraphFace[],
  after: ParagraphFace[],
  beside?: ParagraphFace[],
): Line[] =>
  lineUp(
    before,
    after,
    (old, next): Paired => ({ kind: 'changed', was: old.read, now: next.read }),
    beside,
  );

/** The words that another version gives each paragraph it changes, by the paragraph's index. */
const wordsBeside = (before: ParagraphFace[], beside: ParagraphFace[]) =>
  new Map(
    linedUp(before, beside).flatMap((line): [number, string][] =>
      line.kind === 'changed' ? [[line.was.paragraph, plainText(line.now.text)]] : [],
    ),
  );

/**
 * The lists two versions of a document share, by their paragraphs: for each list of `was`, by its
 * override, the override of the same list in `now`.
 *
 * @param project - The project's styles, which name the documents' styles.
 * @param was - The old version.
 * @param now - The new version.
 * @param before - The old version's paragraphs, read already.
 * @returns Each shared list's override in `now`, by its override in `was`.
 */
function listsAcross(
  project: Styles,
  was: DocumentText,
  now: DocumentText,
  before: ParagraphFace[] = documentFaces(project, was),
): Map<number, number> {
  const copies = copiesIn(linedUp(before, documentFaces(project, now)));
  return sharedLists(
    was,
    now,
    copies.map((copy) => ({ from: copy.was, to: copy.now })),
  );
}

/**
 * Edits made from `base`, to make on another version of it, `document`: each list of `base` that
 * a stretch keeps goes in as the same list in `document`, found by its items, whatever number
 * `document` gives it.
 *
 * @param project - The project's styles, which name the documents' styles.
 * @param base - The version the edits were made from.
 * @param document - The version to make them on.
 * @param edits - The edits.
 * @param before - The base's paragraphs, read already.
 * @returns The edits, each stretch with its lists as `document` has them.
 */
export function editsOn(
  project: Styles,
  base: DocumentText,
  document: DocumentText,
  edits: readonly DocumentEdit[],
  before: ParagraphFace[] = documentFaces(project, base),
): DocumentEdit[] {
  const lists = listsAcross(project, base, document, before);
  return edits.map((edit) =>
    edit.kind === 'paragraphs' ? { ...edit, stretch: keptIn(edit.stretch, lists) } : edit,
  );
}

/**
 * Makes edits, all of whose places are in the document as it stands. The document changes in one
 * step once every edit is made, so one that stops leaves it as it was. New text takes the look of
 * `plain` where the document has no plain text.
 */
export const makeEdits = (
  project: Styles,
  document: DocumentText,
  edits: readonly DocumentEdit[],
  plain?: PlainLook,
): Promise<void> => inOneStep(document, (copy) => makeEach(project, copy, edits, plain));

type Restyle = Extract<DocumentEdit, { kind: 'style' }>;

const isRestyle = (edit: DocumentEdit): edit is Restyle => edit.kind === 'style';

/** Edits whose restyle names the layout that the new version's paragraph has. */
const withLayout = (edits: DocumentEdit[], { format }: ParagraphFace): DocumentEdit[] =>
  edits.map((edit) => (isRestyle(edit) ? { ...edit, format } : edit));

/**
 * Edits of one paragraph that also say if it stays on the page of the next one, as the new version's
 * does. A restyle brings the Keep with Next of its style.
 */
const withKeep = (edits: DocumentEdit[], paragraph: number, { keeps }: ParagraphFace) => [
  ...edits,
  { kind: 'keep', paragraph, keep: keeps } satisfies DocumentEdit,
];

/** What is open where each paragraph of the old version starts, and its place in a table. */
interface Starts {
  opens: Open[];
  tables: TablePlace[];
}

/**
 * Where a paragraph of `trial` starts, from where the paragraph before it starts in the old
 * version. The trial's paragraphs before that one are still the old version's.
 */
function startIn(trial: DocumentText, { opens, tables }: Starts, first: number, at: number) {
  let place = tables[first]!;
  for (const paragraph of trial.paragraphs.slice(first, at)) {
    place = placeAfter(place, paragraph);
  }
  const open = openFrom(trial, first, opens[first]!, at);
  return { open, ...(inTable(trial.paragraphs[at]!) && { cell: place }) };
}

/**
 * What is open where each paragraph of `trial` starts. Its paragraphs before `first` are still the
 * old version's, so those come from `opens`, and the rest from the paragraphs from `first` on.
 */
const opensIn =
  (trial: DocumentText, opens: Open[], first: number): OpenAt =>
  (at) =>
    at < first ? opens[at]! : openFrom(trial, first, opens[first]!, at);

/**
 * Makes a paragraph's typed edits in `trial`, and says if that brings it to the new version. Where
 * they do not, the trial's paragraphs are as they were. A read that fails stops the comparison, whose
 * trial goes.
 */
async function reaches(
  project: Styles,
  trial: DocumentText,
  starts: Starts,
  edits: DocumentEdit[],
  { was }: Paired,
  whole: string,
): Promise<boolean> {
  // An edit to a paragraph reaches no further than the markers of those on either side.
  const first = Math.max(was.paragraph - 1, 0);
  const held = structuredClone(trial.paragraphs.slice(first, was.paragraph + 2));
  try {
    await makeEach(project, trial, edits, undefined, opensIn(trial, starts.opens, first));
    const start = startIn(trial, starts, first, was.paragraph);
    if (paragraphFace(project, trial, was.paragraph, start).whole === whole) {
      return true;
    }
  } catch (error) {
    if (isFailedRead(error)) {
      throw error;
    }
    // A typed edit that the library cannot make says only that this paragraph goes whole.
  }
  // A style or list the edits added stays in the document's tables. No later check reads it: a
  // check reads a paragraph's style by its name, and its list by its shape.
  trial.paragraphs.splice(first, held.length, ...held);
  return false;
}

/**
 * The lines to send whole so that the edits give the new version. A typed edit can take its look, or
 * its block, from the paragraphs beside it, which other edits change too.
 */
async function missedLines(
  project: Styles,
  { was, faces, lines, places, whole }: Lined,
  edits: DocumentEdit[],
): Promise<number[]> {
  const made = await edited(project, was, edits);
  const reads = documentFaces(project, made);
  const open = (at: number) => lines[at] && !isGap(lines[at]) && !whole.has(at);
  return lines.flatMap((line, at) => {
    if (line.kind === 'removed') {
      return [];
    }
    const { now: place } = places[at]!;
    const [got, wanted] = [reads[place]!, faces.now[place]!];
    const isMissed = got.whole !== wanted.whole || got.edge !== wanted.edge;
    return isMissed ? [at, at - 1, at + 1].filter(open).slice(0, 1) : [];
  });
}

/**
 * The edits that turn one version of a document into another. Once made, they give `now`. It tries
 * the edits on a copy of `was`, and waits for the file of each image whose size an edit needs.
 */
export const documentEdits = async (
  project: Styles,
  was: DocumentText,
  now: DocumentText,
): Promise<DocumentEdit[]> => (await editGroups(project, was, now)).flatMap((group) => group.edits);

/**
 * The edits of one side of a merge, with the paragraphs of the base, `before`, read already, so that
 * the merge reads its base once for both sides. It reads each paragraph of `now`
 * once. `beside` is the paragraphs of the version to merge with. A change that fits at more than one
 * place goes where that version has it, so a change that both versions make is one edit.
 *
 * A restyle takes its look from the paragraphs beside it, and another version can have others there. So
 * each restyle names its layout, and two restyles with other layouts are two changes. `isAlone` says
 * whether the other version leaves a paragraph as it was. A restyled one that it leaves goes whole. A
 * restyle also brings the Keep with Next of its style, so an edit after it says what the new version has.
 */
export async function editsFrom(
  project: Styles,
  was: DocumentText,
  now: DocumentText,
  before: ParagraphFace[],
  {
    beside,
    isAlone = () => false,
  }: { beside?: ParagraphFace[]; isAlone?: (paragraph: number) => boolean },
): Promise<DocumentEdit[]> {
  const { lined, groups } = await lineEdits(project, was, now, before, beside);
  const edits = groups.flatMap((group) => {
    const restyle = group.edits.find(isRestyle);
    if (!restyle) {
      return group.edits;
    }
    if (isAlone(restyle.paragraph)) {
      return [wholeEdit(lined, group.from, group.to)];
    }
    const face = lined.faces.now[lined.places[group.from]!.now]!;
    const laidOut = withLayout(group.edits, face);
    const says = laidOut.some(({ kind }) => kind === 'keep');
    return says ? laidOut : withKeep(laidOut, restyle.paragraph, face);
  });
  return [...edits, ...commentGroups(project, was, now).flatMap((group) => group.edits)];
}

/**
 * Edits that go together: those of a stretch of the lines `compareDocument` lines up, or of one
 * comment. A caller can make any of a document's groups without the others, as each names the
 * document as it was.
 */
export type EditGroup =
  | {
      /** The first of the lines, by its place in the comparison's `lines`. */
      from: number;
      /** The line after the last. */
      to: number;
      /** The edits that make those lines as they now stand. */
      edits: DocumentEdit[];
    }
  | {
      /** The comment's ID. */
      comment: string;
      /** The edits that make the comment as it now stands. */
      edits: DocumentEdit[];
    };

/**
 * The edits that turn one version of a document into another, by the lines or comment each changes,
 * in order, so that a caller can make part of a change and leave the rest.
 *
 * @param project - The project's styles, which name the documents' styles.
 * @param was - The old version.
 * @param now - The new version.
 * @param before - The old version's paragraphs, read already.
 * @param beside - The paragraphs of another version of the old one, read already. A change that fits
 *   at more than one place goes where that version has it.
 * @returns Each group of edits, the lines' first, in their order, then the comments'.
 */
export async function editGroups(
  project: Styles,
  was: DocumentText,
  now: DocumentText,
  before: ParagraphFace[] = documentFaces(project, was),
  beside?: ParagraphFace[],
): Promise<EditGroup[]> {
  const { groups } = await lineEdits(project, was, now, before, beside);
  return [...groups, ...commentGroups(project, was, now)];
}

/**
 * The lists of the new version that the old one has too, by their overrides. One that numbers in one
 * version only is another list: its items would go in as those of the old one, with its markers. So is
 * one that starts at another number.
 */
function listsKept(was: DocumentText, now: DocumentText, lines: Line[]): Map<number, number> {
  const copies = copiesIn(lines).map((copy) => ({ from: copy.now, to: copy.was }));
  return new Map(
    [...sharedLists(now, was, copies)].filter(([override, as]) =>
      countAlike({ document: now, override }, { document: was, override: as }),
    ),
  );
}

/** The edits of each stretch of two versions' lines, and the lines. Once made, they give `now`. */
async function lineEdits(
  project: Styles,
  was: DocumentText,
  now: DocumentText,
  before: ParagraphFace[],
  beside: ParagraphFace[] | undefined,
) {
  const faces = documentFaces(project, now);
  const lines = linedUp(before, faces, beside);
  const others = beside && wordsBeside(before, beside);
  const places = linePlaces(lines);
  const lists = listsKept(was, now, lines);
  const trial = structuredClone(was);
  const starts = { opens: opensAt(was), tables: tableStarts(was) };
  const typed = new Map<number, DocumentEdit[]>();
  const whole = new Set<number>();
  for (let at = lines.length - 1; at >= 0; at -= 1) {
    const line = lines[at]!;
    if (line.kind !== 'changed') {
      continue;
    }
    const edits = typedEdits(line, others?.get(line.was.paragraph));
    const face = faces[places[at]!.now]!;
    // A restyle says no layout of its own where the one that it brings is the new version's.
    const laidOut = edits.some(isRestyle) ? [withLayout(edits, face)] : [];
    const typings = [edits, ...laidOut];
    const keeping = typings.map((each) => withKeep(each, line.was.paragraph, face));
    for (const each of [...typings, ...keeping]) {
      if (!typed.has(at) && (await reaches(project, trial, starts, each, line, face.whole))) {
        typed.set(at, each);
      }
    }
    if (!typed.has(at)) {
      whole.add(at);
    }
  }
  const lined: Lined = {
    was,
    now,
    lines,
    places,
    lists,
    faces: { was: before, now: faces },
    typed,
    whole,
  };
  recutBlocks(lined);
  let groups = lineGroups(lined);
  let edits = groups.flatMap((group) => group.edits);
  let missed = edits.some(looksAround) ? await missedLines(project, lined, edits) : [];
  while (missed.length > 0) {
    missed.forEach((at) => whole.add(at));
    groups = lineGroups(lined);
    edits = groups.flatMap((group) => group.edits);
    missed = await missedLines(project, lined, edits);
  }
  return { lined, groups };
}

/** A document with edits made. The one given stays as it was. */
async function edited(project: Styles, document: DocumentText, edits: readonly DocumentEdit[]) {
  const copy = structuredClone(document);
  await makeEach(project, copy, edits);
  return copy;
}

/** One change that does what `first`, then `second`, do: `second` names places after `first`. */
export async function composeEdits(
  project: Styles,
  document: DocumentText,
  first: readonly DocumentEdit[],
  second: readonly DocumentEdit[],
): Promise<DocumentEdit[]> {
  const made = await edited(project, await edited(project, document, first), second);
  return await documentEdits(project, document, made);
}

/**
 * The edits that take back some of a change and keep the rest, by places in the document as the
 * change left it. So a person can take back a part of a change.
 */
export async function reverseEdits(
  project: Styles,
  document: DocumentText,
  edits: readonly DocumentEdit[],
  undone: readonly DocumentEdit[] = edits,
): Promise<DocumentEdit[]> {
  const kept = edits.filter((edit) => !undone.includes(edit));
  return await documentEdits(
    project,
    await edited(project, document, edits),
    await edited(project, document, kept),
  );
}
