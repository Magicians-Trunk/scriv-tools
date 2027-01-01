/**
 * The splits and the joins of paragraphs that one side of a merge made, where the other side changed
 * the same paragraphs. A split or a join changes only where a paragraph ends, and leaves each word
 * between the same two words. So the merge makes it in every version first. Then each version has the
 * same paragraphs, and the merge compares only their words.
 */
import { textTokens } from './align.ts';
import { matches } from './diff.ts';
import type { EditConflict } from '../edit/edit-rebase.ts';
import { isRange } from '../edit/edit-rebase.ts';
import { linesOf } from '../edit/split-paragraphs.ts';
import { cutParagraph, joinParagraphs } from '../edit/cut-paragraph.ts';
import type { BaseSpan } from '../edit/cut-paragraph.ts';
import type { DocumentText } from '../document/document.ts';
import { runsOn } from '../rtf/markup.ts';
import type { Inline } from '../edit/edit-pieces.ts';
import type { DocumentEdit } from '../edit/editable.ts';
import type { Sides } from './page-merge.ts';
import type { ParagraphFace } from './paragraph-faces.ts';
import { plainText } from './text-compare.ts';

/** A word, or a mark of punctuation, of a version: where it stands. */
interface Token {
  text: string;
  /** Its place among the words of the version. */
  place: number;
  paragraph: number;
  start: number;
  end: number;
  /** How many notes and pictures of its paragraph stand before it. */
  notes: number;
}

/**
 * Where a side has each word of the base, and the paragraphs of the base that it changed, or put new
 * ones beside.
 */
interface Placed {
  /** The words of the side. */
  tokens: readonly Token[];
  /** The word of the side for each word of the base. None for one that it lacks. */
  at: (Token | undefined)[];
  changed: ReadonlySet<number>;
}

/** Two words of one version with a place between them, where what it typed there is before that place. */
type Gap = readonly [Token, Token];

/** A split or a join of paragraphs by one side. */
interface Break {
  /** The place in each version, the base's between two words that stand side by side. */
  gaps: Sides<Gap>;
  by: 'ours' | 'theirs';
}

/** The words at the two sides of each end of a paragraph, where no space stands beside it. */
function wordsAcross(faces: readonly ParagraphFace[]): [string, string][] {
  const ends = textTokens(faces.map(({ read }) => plainText(read.text)));
  return ends.slice(1).flatMap((next, at): [string, string][] => {
    const [last, first] = [ends[at]!.at(-1), next[0]];
    return last?.trim() && first?.trim() ? [[last, first]] : [];
  });
}

/**
 * The words of some paragraphs and their notes, in order. A word that `cuts` has is two, as a paragraph
 * can end inside it in another version.
 */
function tokensOf(faces: readonly ParagraphFace[], cuts: ReadonlyMap<string, string[]>): Token[] {
  const texts = textTokens(faces.map(({ read }) => plainText(read.text)));
  const tokens: Token[] = [];
  for (const [paragraph, pieces] of texts.entries()) {
    const notes = notesAt(faces[paragraph]!.read.text);
    const { length } = notes;
    let end = 0;
    const add = (text: string, start: number, past: number, before: number) =>
      tokens.push({ text, place: tokens.length, paragraph, start, end: past, notes: before });
    const addNotes = (to: number) => {
      while (notes[0] && notes[0].at <= to) {
        const before = length - notes.length;
        const { text, at } = notes.shift()!;
        add(text, at, at, before);
      }
    };
    for (const text of pieces.flatMap((piece) => cuts.get(piece) ?? [piece])) {
      const start = end;
      end += text.length;
      addNotes(start);
      if (text.trim() !== '') {
        add(text, start, end, length - notes.length);
      }
    }
    addNotes(end);
  }
  return tokens;
}

/** Each note and picture of a paragraph, by where it stands in the paragraph's text. */
function notesAt(text: readonly Inline[]) {
  let at = 0;
  return text.flatMap((piece) => {
    if (piece.note !== undefined) {
      return [{ at, text: JSON.stringify([piece.note, piece.text]) }];
    }
    at += piece.text.length;
    return [];
  });
}

/** The words of each paragraph, by its place. */
const byParagraph = (tokens: readonly Token[]) => Map.groupBy(tokens, ({ paragraph }) => paragraph);

/**
 * Finds the words of the base in another version: each paragraph that reads the same has them all, and
 * those between two such paragraphs are compared together, wherever a paragraph ends there.
 */
function placedIn(
  base: ParagraphFace[],
  tokens: readonly Token[],
  side: ParagraphFace[],
  beside: ParagraphFace[],
  sideTokens: readonly Token[],
): Placed {
  const [own, others] = [byParagraph(tokens), byParagraph(sideTokens)];
  const at: Placed['at'] = [];
  const changed = new Set<number>();
  let was: Token[] = [];
  let now: Token[] = [];
  let next = 0;
  const compare = () => {
    const places = Array.from({ length: was.length }, (): Token | undefined => undefined);
    const texts = [was, now].map((each) => each.map(({ text }) => text));
    for (const { a, b, length } of matches(texts[0]!, texts[1]!)) {
      places.splice(a, length, ...now.slice(b, b + length));
    }
    at.push(...places);
    [was, now] = [[], []];
  };
  for (const line of linesOf(base, side, beside)) {
    if (line.kind === 'same') {
      compare();
      at.push(...(others.get(line.now.paragraph) ?? []));
      next += 1;
      continue;
    }
    changed.add(next);
    if (line.kind === 'added') {
      changed.add(next - 1);
    } else {
      next += 1;
      was.push(...(own.get(line.was.paragraph) ?? []));
    }
    if (line.kind !== 'removed') {
      now.push(...(others.get(line.now.paragraph) ?? []));
    }
  }
  compare();
  return { tokens: sideTokens, at, changed };
}

/** How many ends of paragraphs stand between two words. */
const endsBetween = (one: Token, other: Token) => other.paragraph - one.paragraph;

/** A version of a document, with its paragraphs read. */
interface Version {
  text: DocumentText;
  faces: ParagraphFace[];
}

/** The nearest word of a side on one side of a place, for a paragraph of the base. */
function nearest({ at }: Placed, base: readonly Token[], place: number, by: -1 | 1) {
  const { paragraph } = base[place]!;
  let index = place;
  while (base[index]?.paragraph === paragraph && !at[index]) {
    index += by;
  }
  return base[index]?.paragraph === paragraph ? at[index] : undefined;
}

/**
 * Where a side has the place between two words that stand side by side in the base. Where it lacks one of
 * them, the other says the place. None where it lacks both, and none between two paragraphs of which it
 * lacks one.
 */
function gapIn(side: Placed, base: readonly Token[], place: number): Gap | undefined {
  const [one, other] = [side.at[place], side.at[place + 1]];
  if (one && other) {
    return [one, other];
  }
  const [last, next] = [nearest(side, base, place, -1), nearest(side, base, place + 1, 1)];
  const ends = endsBetween(base[place]!, base[place + 1]!);
  if (ends > 0) {
    if (!last || !next) {
      return undefined;
    }
    if (endsBetween(last, next) === ends) {
      return [last, next];
    }
  }
  if (one) {
    const after = side.tokens[one.place + 1];
    return after && (next || endsBetween(one, after) === 0) ? [one, after] : undefined;
  }
  const before = other && side.tokens[other.place - 1];
  // The end of a paragraph right between two words counts once, after the first.
  const isCounted = !before || ((before === last || !last) && endsBetween(before, other) > 0);
  return isCounted ? undefined : [before, other];
}

/** Whether two words are in no table, where a paragraph of a cell is a part of the whole table. */
const isText = ({ faces }: Version, gap: Gap) =>
  gap.every(({ paragraph }) => !faces[paragraph]!.read.cell);

/** Whether two words are in one paragraph, or in paragraphs of one style that no note runs across. */
function mayJoin({ text, faces }: Version, [{ paragraph: first }, { paragraph: last }]: Gap) {
  const [one, other] = [faces[first]!, faces[last]!];
  const isOneStyle =
    one.read.style === other.read.style &&
    one.read.level === other.read.level &&
    (one.read.style === undefined || other.edge === 'joined');
  return first === last || (isOneStyle && !text.paragraphs[first]!.content.some(runsOn));
}

/**
 * The splits and the joins that the merge can make in every version. None where no side changed a
 * paragraph that the other one split or joined. Else all of them, as a join can reach on to another.
 */
function breaksIn(base: readonly Token[], ours: Placed, theirs: Placed, versions: Sides<Version>) {
  const breaks: Break[] = [];
  let isShared = false;
  for (const place of base.keys()) {
    const gap = [base[place]!, base[place + 1]!] as const;
    if (!gap[1]) {
      break;
    }
    const [mine, other] = [ours, theirs].map((each) => gapIn(each, base, place));
    if (!mine || !other) {
      continue;
    }
    const ends = endsBetween(...gap);
    const isBreak = (side: Gap) => (endsBetween(...side) === 0) !== (ends === 0);
    const isSame =
      (isBreak(mine) && isBreak(other)) ||
      [mine, other].some((side) => endsBetween(...side) === ends);
    const places = [
      [versions.base, gap],
      [versions.ours, mine],
      [versions.theirs, other],
    ] as const;
    if (
      (isBreak(mine) || isBreak(other)) &&
      isSame &&
      places.every(
        ([version, side]) => isText(version, side) && (ends === 0 || mayJoin(version, side)),
      )
    ) {
      const by = isBreak(mine) ? 'ours' : 'theirs';
      breaks.push({ gaps: { base: gap, ours: mine, theirs: other }, by });
      isShared ||= [ours, theirs].every(({ changed }) =>
        gap.some(({ paragraph }) => changed.has(paragraph)),
      );
    }
  }
  return isShared ? breaks : [];
}

/** Whether a paragraph starts with a space, or ends with one. A note there is no space. */
const startsSpaced = ({ read: { text } }: ParagraphFace) =>
  text[0]?.note === undefined && /^\s/u.test(plainText(text));
const endsSpaced = ({ read: { text } }: ParagraphFace) =>
  text.at(-1)?.note === undefined && /\s$/u.test(plainText(text));

/**
 * A version with each split and join made that it does not have. A split leaves the space there where
 * the side that made it has it. What a side typed there stays with the words before it.
 */
function withBreaks(
  side: keyof Sides<Version>,
  versions: Sides<Version>,
  breaks: readonly Break[],
) {
  const { text: given, faces } = versions[side];
  const text = structuredClone(given);
  const spans: BaseSpan[][] = faces.map((_, paragraph) => [{ at: 0, paragraph, start: 0 }]);
  for (const { gaps, by } of breaks.toReversed()) {
    const [one, next] = gaps[side];
    const [first, second] = gaps[by];
    const isSplit = endsBetween(first, second) > 0;
    if (isSplit === endsBetween(one, next) > 0) {
      continue;
    }
    const face = faces[one.paragraph]!;
    if (isSplit) {
      const before = plainText(face.read.text).slice(0, next.start);
      const space = { start: Math.max(before.trimEnd().length, one.end), end: next.start };
      const parts = versions[by].faces;
      if (endsSpaced(parts[first.paragraph]!)) {
        space.start = space.end;
      } else if (startsSpaced(parts[second.paragraph]!)) {
        space.end = space.start;
      }
      const { edge } = parts[second.paragraph]!;
      cutParagraph(text, one.paragraph, { ...space, notes: next.notes }, edge, spans);
      continue;
    }
    const isSpaced =
      first.end === second.start || endsSpaced(face) || startsSpaced(faces[next.paragraph]!);
    const space = isSpaced ? '' : ' ';
    joinParagraphs(text, { first: one.paragraph, count: endsBetween(one, next), space }, spans);
  }
  return { text, spans };
}

/** Three versions with the same splits and joins, and the way back to the base as it was. */
export interface SharedBreaks {
  versions: Sides<DocumentText>;
  /** A conflict of those versions, with its places in the base as it was. */
  inBase: (conflict: EditConflict) => EditConflict;
}

/** An edit to the base with the splits and the joins, as an edit to the base as it was. */
function editInBase(
  edit: DocumentEdit,
  spans: readonly BaseSpan[][],
  base: readonly ParagraphFace[],
): DocumentEdit {
  const placeOf = (paragraph: number, offset: number) => {
    const span = spans[paragraph]!.findLast(({ at }) => at <= offset)!;
    return { paragraph: span.paragraph, offset: span.start + offset - span.at };
  };
  /** The paragraph of the base that starts at a paragraph or next after its start. */
  const startOf = (paragraph: number) => {
    const span = spans[paragraph]?.[0];
    return span ? span.paragraph + (span.start > 0 ? 1 : 0) : base.length;
  };
  if (isRange(edit)) {
    const start = placeOf(edit.paragraph, edit.start);
    const end = placeOf(edit.paragraph, edit.end);
    // An edit across a join is in two paragraphs of the base, and names its words in the first.
    const last =
      start.paragraph === end.paragraph
        ? end.offset
        : plainText(base[start.paragraph]!.read.text).length;
    return { ...edit, paragraph: start.paragraph, start: start.offset, end: last };
  }
  if ('paragraph' in edit) {
    return { ...edit, paragraph: placeOf(edit.paragraph, 0).paragraph };
  }
  if ('first' in edit) {
    const first = startOf(edit.first);
    return { ...edit, first, count: startOf(edit.first + edit.count) - first };
  }
  return edit;
}

/**
 * Makes the splits and the joins of each side in every version, where the other side changed those
 * paragraphs too.
 *
 * @param versions - The three versions, each with its paragraphs, read already.
 * @returns The versions with the same splits and joins. None where there is nothing to share.
 */
export function withSharedBreaks(versions: Sides<Version>): SharedBreaks | undefined {
  const { base, ours, theirs } = versions;
  const across = [base, ours, theirs].flatMap(({ faces }) => wordsAcross(faces));
  const cuts = new Map(across.map((parts) => [parts.join(''), parts]));
  const tokens = tokensOf(base.faces, cuts);
  const [mine, other] = [tokensOf(ours.faces, cuts), tokensOf(theirs.faces, cuts)];
  const placed = {
    ours: placedIn(base.faces, tokens, ours.faces, theirs.faces, mine),
    theirs: placedIn(base.faces, tokens, theirs.faces, ours.faces, other),
  };
  const breaks = breaksIn(tokens, placed.ours, placed.theirs, versions);
  if (breaks.length === 0) {
    return undefined;
  }
  const was = withBreaks('base', versions, breaks);
  const { text: ourText } = withBreaks('ours', versions, breaks);
  const { text: theirText } = withBreaks('theirs', versions, breaks);
  return {
    versions: { base: was.text, ours: ourText, theirs: theirText },
    inBase: ({ reason, edit, over }) => ({
      reason,
      edit: editInBase(edit, was.spans, base.faces),
      over: editInBase(over, was.spans, base.faces),
    }),
  };
}
