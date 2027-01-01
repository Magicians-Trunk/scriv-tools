/**
 * The edits of two versions' lines, once each line is typed or goes whole: the stretches of lines that
 * go as paragraphs, and the edits that make them.
 */
import type { DocumentLine } from '../compare/document-compare.ts';
import type { ParagraphFace } from '../compare/paragraph-faces.ts';
import type { DocumentText } from '../document/document.ts';
import type { ReadParagraph } from './edit-pieces.ts';
import { cutsNote, cutsTable } from './edit-places.ts';
import { changedEdges, stretchOf } from './edit-stretch.ts';
import type { DocumentEdit } from './editable.ts';
import type { Paired } from './typed-edits.ts';
import { same } from '../rtf/rich-text.ts';

/** A paragraph of either version, lined up with its other version. */
export type Line = DocumentLine | Paired;

/** The lines of two versions, with what the edits between them are made of. */
export interface Lined {
  was: DocumentText;
  now: DocumentText;
  lines: Line[];
  places: { was: number; now: number }[];
  lists: Map<number, number>;
  /** The paragraphs of each version. */
  faces: { was: ParagraphFace[]; now: ParagraphFace[] };
  /** The typed edits of each line that they bring to the new version. */
  typed: Map<number, DocumentEdit[]>;
  /** The lines that go as whole paragraphs. */
  whole: Set<number>;
}

/** Where in its table a paragraph is. */
const cellPlace = ({ cell }: ReadParagraph) => cell && [cell.row, cell.column, cell.part];

/** Whether a line changes a table's shape, which only the table as a whole can do. */
function reshapesTable(line: Line): boolean {
  if (line.kind === 'added') {
    return !!line.now.cell;
  }
  if (line.kind === 'removed') {
    return !!line.was.cell;
  }
  return !same(cellPlace(line.was), cellPlace(line.now));
}

export const isGap = ({ kind }: Line) => kind === 'added' || kind === 'removed';

/** Where each line starts in each version, and where the last ends. */
export function linePlaces(lines: Line[]) {
  let was = 0;
  let now = 0;
  const places = lines.map((line) => {
    const place = { was, now };
    if (line.kind !== 'added') {
      was += 1;
    }
    if (line.kind !== 'removed') {
      now += 1;
    }
    return place;
  });
  return [...places, { was, now }];
}

/**
 * The runs of lines that go as whole paragraphs: those `rough` says must, widened to what can be
 * cut there, and to what came and went beside them.
 */
function wholeRuns(
  lines: Line[],
  was: DocumentText,
  now: DocumentText,
  rough: (line: Line, at: number) => boolean,
) {
  const places = linePlaces(lines);
  const cuts = (at: number) =>
    [cutsTable, cutsNote].some((cut) => cut(was, places[at]!.was) || cut(now, places[at]!.now));
  const runs: { from: number; to: number }[] = [];
  for (const [at, line] of lines.entries()) {
    if (!rough(line, at)) {
      continue;
    }
    let from = at;
    let to = at + 1;
    while (cuts(from) || (from > 0 && isGap(lines[from - 1]!))) {
      from -= 1;
    }
    while (cuts(to) || (to < lines.length && isGap(lines[to]!))) {
      to += 1;
    }
    const last = runs.at(-1);
    if (last && from <= last.to) {
      last.to = to;
    } else {
      runs.push({ from, to });
    }
  }
  return runs;
}

/** The edit that makes lines from `from` to `to` whole. */
export function wholeEdit(
  { places, now, lists, faces }: Pick<Lined, 'places' | 'now' | 'lists' | 'faces'>,
  from: number,
  to: number,
): DocumentEdit {
  const first = places[from]!.was;
  const count = places[to]!.was - first;
  const added = places[to]!.now - places[from]!.now;
  if (added === 0) {
    return { kind: 'remove', first, count };
  }
  const stretch = stretchOf(now, places[from]!.now, added, lists);
  const was = { before: faces.was[first]?.edge, after: faces.was[first + count]?.edge };
  return {
    kind: 'paragraphs',
    first,
    count,
    stretch: { ...stretch, edges: changedEdges(was, stretch.edges, count) },
  };
}

/** The edits of the lines, those of each stretch of them together. */
export function lineGroups(lined: Lined) {
  const { was, now, lines, places, typed, whole } = lined;
  const crossesNote = (at: number) =>
    cutsNote(was, places[at]!.was) || cutsNote(now, places[at]!.now);
  const runs = wholeRuns(
    lines,
    was,
    now,
    (line, at) =>
      reshapesTable(line) ||
      whole.has(at) ||
      (isGap(line) && (crossesNote(at) || crossesNote(at + 1))),
  );
  const groups: { from: number; to: number; edits: DocumentEdit[] }[] = [];
  for (let at = 0; at < lines.length;) {
    const run = runs.find(({ from }) => from === at);
    let to = at;
    while (to < lines.length && isGap(lines[to]!)) {
      to += 1;
    }
    if (run) {
      to = run.to;
    }
    const typedHere = typed.get(at);
    if (to > at) {
      groups.push({ from: at, to, edits: [wholeEdit(lined, at, to)] });
    } else if (typedHere) {
      groups.push({ from: at, to: at + 1, edits: typedHere });
    }
    at = Math.max(to, at + 1);
  }
  return groups;
}

/**
 * Adds an edit for each line that a block starts or ends at in one version only, where no paragraph
 * came or went before it. The words of such a line can be the same in both. A style that the project
 * does not have has no name for an edit, so its line goes whole.
 */
export function recutBlocks({ faces, lines, places, typed, whole }: Lined): void {
  for (const [at, line] of lines.entries()) {
    const before = lines[at - 1];
    if (!before || isGap(before) || line.kind === 'added' || line.kind === 'removed') {
      continue;
    }
    const was = faces.was[places[at]!.was]!.edge;
    const block = faces.now[places[at]!.now]!.edge;
    const { paragraph, style } = line.was;
    const isRecut = was && block && was !== block && style === line.now.style;
    if (!isRecut || whole.has(at)) {
      continue;
    }
    if (style === undefined) {
      whole.add(at);
      continue;
    }
    const recut: DocumentEdit = { kind: 'style', paragraph, style, block };
    typed.set(at, [recut, ...(typed.get(at) ?? [])]);
  }
}

/** Whether an edit can come out otherwise beside other paragraphs: all but one of words alone. */
export const looksAround = (edit: DocumentEdit) =>
  !(edit.kind === 'replace' && typeof edit.text === 'string') && edit.kind !== 'paragraphs';
