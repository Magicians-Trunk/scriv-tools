/**
 * The splits and the joins of paragraphs that one side of a merge made, where the other side changed
 * the same paragraphs. A split or a join changes only where a paragraph ends, and leaves each word
 * between the same two words. So the merge makes it in every version first. Then each version has the
 * same paragraphs, and the merge compares only their words.
 *
 * It does so only where each split and each join has one possible place in all three versions. Each run of
 * paragraphs that the splits and the joins tie together is shared whole, or not at all.
 */
import { textTokens } from './align.ts';
import type { EditConflict } from '../edit/edit-rebase.ts';
import { isRange } from '../edit/edit-rebase.ts';
import { isRewritten, linesOf } from '../edit/split-paragraphs.ts';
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

/** Two words of one version side by side, with the place between them. */
type Gap = readonly [Token, Token];

/** The two sides of a merge. */
const CHANGED = ['ours', 'theirs'] as const;

type Side = (typeof CHANGED)[number];

/** A split or a join of paragraphs by one side. */
interface Break {
  /** The place in each version. None in the base where both sides have the same words, and it has others. */
  gaps: Partial<Sides<Gap>>;
  by: Side;
}

/** A run of paragraphs of the base: the first, and the one past the last. */
export interface Run {
  from: number;
  to: number;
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

/** What a side did to the paragraphs of the base. */
interface Changes {
  /** The place in the side of each paragraph of the base that reads the same. */
  same: ReadonlyMap<number, number>;
  /** The paragraphs that it changed, took away, or put new ones beside. */
  changed: ReadonlySet<number>;
  /** The paragraphs that it put new ones before. */
  added: ReadonlySet<number>;
  /** The paragraphs that it wrote anew. */
  rewritten: ReadonlySet<number>;
}

function changesIn(base: Version, side: Version, beside: Version): Changes {
  const same = new Map<number, number>();
  const changed = new Set<number>();
  const added = new Set<number>();
  const rewritten = new Set<number>();
  let next = 0;
  for (const line of linesOf(base.faces, side.faces, beside.faces)) {
    if (line.kind === 'added') {
      added.add(next);
      changed.add(next - 1).add(next);
      continue;
    }
    if (line.kind === 'same') {
      same.set(next, line.now.paragraph);
    } else {
      changed.add(next);
    }
    if (isRewritten(line)) {
      rewritten.add(next);
    }
    next += 1;
  }
  return { same, changed, added, rewritten };
}

/**
 * The most pairs of words that `soleMatches` compares, so that two long texts take no more memory than a
 * picture does. Longer runs of changed paragraphs share nothing.
 */
const PAIR_LIMIT = 4_000_000;

/**
 * The match of each word of a first list in a second one, where each way to match the most words in order
 * gives it that one match. None for any other word, and for each word of two lists that are too long.
 */
function soleMatches(a: readonly Token[], b: readonly Token[]): (Token | undefined)[] {
  const sole = a.map((): Token | undefined => undefined);
  const width = b.length + 1;
  if (a.length * width > PAIR_LIMIT) {
    return sole;
  }
  // The most words that match before two places, and after them.
  const before = new Uint16Array((a.length + 1) * width);
  const after = new Uint16Array((a.length + 1) * width);
  for (const [i, { text }] of a.entries()) {
    for (const [j, other] of b.entries()) {
      const at = i * width + j;
      before[at + width + 1] =
        text === other.text ? before[at]! + 1 : Math.max(before[at + width]!, before[at + 1]!);
    }
  }
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      const at = i * width + j;
      after[at] =
        a[i]!.text === b[j]!.text
          ? after[at + width + 1]! + 1
          : Math.max(after[at + width]!, after[at + 1]!);
    }
  }
  const most = after[0]!;
  for (const [i, { text }] of a.entries()) {
    const row = i * width;
    const found: Token[] = [];
    let isSkipped = most === before[row + b.length]! + after[row + width + b.length]!;
    for (const [j, other] of b.entries()) {
      const at = row + j;
      isSkipped ||= most === before[at]! + after[at + width]!;
      if (text === other.text && most === before[at]! + 1 + after[at + width + 1]!) {
        found.push(other);
      }
    }
    if (found.length === 1 && !isSkipped) {
      [sole[i]] = found;
    }
  }
  return sole;
}

/** How many ends of paragraphs stand between two words. */
const endsBetween = (one: Token, other: Token) => other.paragraph - one.paragraph;

/** A version of a document, with its paragraphs read. */
interface Version {
  text: DocumentText;
  faces: ParagraphFace[];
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

/** A run of paragraphs that a side changed, in every version, between two that read the same in all. */
interface Region {
  tokens: Sides<readonly Token[]>;
  /** The word of each side for each word of the base, where there is one that it can be. */
  at: Record<Side, (Token | undefined)[]>;
  /** The paragraphs of the base. */
  run: Run;
  /** The paragraphs of each version. */
  runs: Sides<Run>;
}

/** The paragraphs of a run. */
const placesIn = ({ from, to }: Run) => Array.from({ length: to - from }, (_, at) => from + at);

/** The runs of paragraphs that both sides changed, each between two paragraphs that no side changed. */
function regionsIn(
  versions: Sides<Version>,
  tokens: Sides<readonly Token[]>,
  changes: Record<Side, Changes>,
): Region[] {
  const words = {
    base: Map.groupBy(tokens.base, ({ paragraph }) => paragraph),
    ours: Map.groupBy(tokens.ours, ({ paragraph }) => paragraph),
    theirs: Map.groupBy(tokens.theirs, ({ paragraph }) => paragraph),
  };
  const wordsIn = (side: keyof Sides<Version>, run: Run) =>
    placesIn(run).flatMap((paragraph) => words[side].get(paragraph) ?? []);
  const regions: Region[] = [];
  let start = { base: 0, ours: 0, theirs: 0 };
  const { length } = versions.base.faces;
  for (let to = 0; to <= length; to += 1) {
    const [mine, other] = CHANGED.map((side) =>
      to === length ? versions[side].faces.length : changes[side].same.get(to),
    );
    if (mine === undefined || other === undefined) {
      continue;
    }
    const run = { from: start.base, to };
    if (CHANGED.every((side) => placesIn(run).some((at) => changes[side].changed.has(at)))) {
      const base = wordsIn('base', run);
      const runs = {
        base: run,
        ours: { from: start.ours, to: mine },
        theirs: { from: start.theirs, to: other },
      };
      const ours = wordsIn('ours', runs.ours);
      const theirs = wordsIn('theirs', runs.theirs);
      const at = { ours: soleMatches(base, ours), theirs: soleMatches(base, theirs) };
      regions.push({ tokens: { base, ours, theirs }, at, run, runs });
    }
    start = { base: to + 1, ours: mine + 1, theirs: other + 1 };
  }
  return regions;
}

/** Where text that a side typed between two words stands: in the paragraph of the first, of the last, or else. */
function typedAt(
  all: readonly Token[],
  [one, next]: Gap,
): 'before' | 'after' | 'between' | undefined {
  const typed = all.slice(one.place + 1, next.place);
  if (typed.length === 0) {
    return undefined;
  }
  if (typed.every(({ paragraph }) => paragraph === one.paragraph)) {
    return 'before';
  }
  return typed.every(({ paragraph }) => paragraph === next.paragraph) ? 'after' : 'between';
}

/** Whether all that stands between two words is ends of paragraphs, blank ones, and text beside the words. */
const isOpen = ({ faces }: Version, all: readonly Token[], [one, next]: Gap) =>
  all
    .slice(one.place + 1, next.place)
    .every(({ paragraph }) => paragraph === one.paragraph || paragraph === next.paragraph) &&
  faces.slice(one.paragraph, next.paragraph + 1).every(({ read }) => !read.cell);

/**
 * What becomes of a split or a join between two words that stand side by side in the base. It is a
 * conflict where a split has more than one place for the text that the other side typed there. None where
 * the two words are not in each version, or where the other side has more than blank paragraphs there.
 */
function breakAt(
  versions: Sides<Version>,
  tokens: Sides<readonly Token[]>,
  gaps: Sides<Gap>,
): Break | 'conflict' | undefined {
  const ends = endsBetween(...gaps.base);
  const isBreak = (side: Side) => (endsBetween(...gaps[side]) === 0) !== (ends === 0);
  const by = isBreak('ours') ? 'ours' : 'theirs';
  const other = by === 'ours' ? 'theirs' : 'ours';
  const sides = ['base', ...CHANGED] as const;
  if (ends > 0) {
    const mayShare = sides.every(
      (side) =>
        [0, ends].includes(endsBetween(...gaps[side])) &&
        isOpen(versions[side], tokens[side], gaps[side]) &&
        mayJoin(versions[side], gaps[side]),
    );
    return mayShare ? { gaps, by } : undefined;
  }
  if (!sides.every((side) => isText(versions[side], gaps[side]))) {
    return undefined;
  }
  const typed = typedAt(tokens[by], gaps[by]);
  const beside = typedAt(tokens[other], gaps[other]);
  if (!typed && !beside) {
    return { gaps, by };
  }
  if (isBreak(other)) {
    return isSameText(tokens, gaps) ? { gaps, by } : 'conflict';
  }
  if (!beside) {
    return { gaps, by };
  }
  if (!typed || typed === 'between') {
    return 'conflict';
  }
  // The text of the other side goes where that of this one is, so the two are one text or a conflict.
  const [one] = gaps[other];
  const there = typed === 'after' ? ([one, tokens[other][one.place + 1]!] as const) : gaps[other];
  return { gaps: { ...gaps, [other]: there }, by };
}

/** Whether both sides have the same text between two words, with the same ends of paragraphs. */
function isSameText(tokens: Sides<readonly Token[]>, gaps: Sides<Gap>): boolean {
  const [mine, other] = CHANGED.map((side) => {
    const [one, next] = gaps[side];
    return tokens[side]
      .slice(one.place + 1, next.place + 1)
      .map((token) => `${endsBetween(one, token)} ${token.text}`);
  });
  return mine!.length === other!.length && mine!.every((text, at) => text === other![at]);
}

/**
 * The split that one side made in a paragraph to which both sides gave the same new words. None where the
 * paragraph ends at more than one place, as the base does not say which of them goes with which words.
 * None either where the base has each of the words, as the two can then be other copies of one word.
 */
function breakInSame({ tokens: { base, ours, theirs }, run }: Region): Break | undefined {
  const held = new Set(base.map(({ text }) => text));
  const isSame =
    ours.some(({ text }) => !held.has(text)) &&
    run.to - run.from === 1 &&
    ours.length === theirs.length &&
    ours.every(({ text }, at) => text === theirs[at]!.text);
  const splits = isSame
    ? ours.flatMap((_, at) => {
        const gaps = [ours, theirs].map((side) => side.slice(at, at + 2));
        return gaps.some(([one, next]) => next && endsBetween(one!, next) > 0) ? [at] : [];
      })
    : [];
  const [at] = splits;
  if (at === undefined || splits.length > 1) {
    return undefined;
  }
  const gaps = {
    ours: [ours[at]!, ours[at + 1]!] as const,
    theirs: [theirs[at]!, theirs[at + 1]!] as const,
  };
  return { gaps, by: endsBetween(...gaps.ours) > 0 ? 'ours' : 'theirs' };
}

/** What a merge makes of the splits and the joins: those to share, and the paragraphs in conflict. */
interface Found {
  breaks: Break[];
  apart: Run[];
}

/**
 * A run of paragraphs that the splits and the joins tie together. It ends only where a paragraph ends in
 * every version, between two words that each one has.
 */
interface Stretch extends Run {
  breaks: Break[];
  /** The words of the base that a split or a join comes before. */
  places: number[];
  /** Whether each split and each join in it has one place in all versions. */
  isWhole: boolean;
  /** Whether a split in it has more than one place for what the other side typed. */
  isApart: boolean;
}

const emptyStretch = (from: number): Stretch => ({
  from,
  to: from,
  breaks: [],
  places: [],
  isWhole: true,
  isApart: false,
});

/** Whether a paragraph ends between two words in the base, and not in a side, or the other way round. */
const isMoved = (base: Gap, side: Gap) =>
  (endsBetween(...base) === 0) !== (endsBetween(...side) === 0);

/** The paragraph of a word of a run, or its first or last one before and after all words. */
const paragraphOf = (words: readonly (Token | undefined)[], { from, to }: Run, word: number) =>
  word < 0 ? from : (words[word]?.paragraph ?? to - 1);

/**
 * Whether a side can have split or joined paragraphs up to a word of the base, at words that one of the
 * sides lacks. Such a split or join has no one place. Nor has any where neither side has the word for
 * sure, as it can be one that both took away, or two copies of it. The place after the last word is the
 * end of the region, which each version has, and so is the start before the first.
 */
function isUnsure({ tokens: { base }, at, runs }: Region, place: number): boolean {
  const isSure = (side: Side, word: number) =>
    word < 0 || word >= base.length || at[side][word] !== undefined;
  const isMovedBy = (side: Side) => {
    if (!isSure(side, place)) {
      return false;
    }
    let before = place - 1;
    while (!isSure(side, before)) {
      before -= 1;
    }
    const was = paragraphOf(base, runs.base, place) - paragraphOf(base, runs.base, before);
    const now =
      paragraphOf(at[side], runs[side], place) - paragraphOf(at[side], runs[side], before);
    return before < place - 1
      ? was !== now
      : (was === 0) !== (now === 0) &&
          CHANGED.some((each) => !isSure(each, before) || !isSure(each, place));
  };
  return CHANGED.every((side) => !isSure(side, place)) || CHANGED.some(isMovedBy);
}

/**
 * Whether one side moved an end of a paragraph over words that the region has more than once. The side can
 * as well have taken the words away on one side of that end, and typed them on the other.
 */
function isRetyped({ tokens: { base }, at }: Region, places: readonly number[]): boolean {
  const count = Map.groupBy(base, ({ text }) => text);
  const isLike = ({ text }: Token) => count.get(text)!.length > 1;
  return CHANGED.some((side) => {
    const moved = places.filter((place) =>
      isMoved([base[place - 1]!, base[place]!], [at[side][place - 1]!, at[side][place]!]),
    );
    return moved.slice(1).some((place, next) => {
      const from = moved[next]!;
      const [was, now] = [from, place].map((each) => endsBetween(base[each - 1]!, base[each]!));
      return (was === 0) !== (now === 0) && base.slice(from, place).some(isLike);
    });
  });
}

/** The stretches of a region. */
function stretchesIn(
  region: Region,
  versions: Sides<Version>,
  tokens: Sides<readonly Token[]>,
  changes: Record<Side, Changes>,
): Stretch[] {
  const { base } = region.tokens;
  const stretches = [emptyStretch(region.run.from)];
  for (const [place, next] of base.entries()) {
    const stretch = stretches.at(-1)!;
    stretch.isWhole &&= !isUnsure(region, place);
    const words = CHANGED.flatMap((side) => [region.at[side][place - 1], region.at[side][place]]);
    const [mine, myNext, other, otherNext] = words;
    if (!mine || !myNext || !other || !otherNext) {
      continue;
    }
    const gaps: Sides<Gap> = {
      base: [base[place - 1]!, next],
      ours: [mine, myNext],
      theirs: [other, otherNext],
    };
    if (isMoved(gaps.base, gaps.ours) || isMoved(gaps.base, gaps.theirs)) {
      const made = breakAt(versions, tokens, gaps);
      const isAnew = CHANGED.some((side) =>
        gaps.base.some(({ paragraph }) => changes[side].rewritten.has(paragraph)),
      );
      stretch.isApart ||= made === 'conflict';
      stretch.isWhole &&= made !== undefined && !isAnew;
      stretch.places.push(place);
      stretch.breaks.push(...(made && made !== 'conflict' ? [made] : []));
    } else if (endsBetween(...gaps.base) > 0) {
      stretch.to = next.paragraph;
      stretches.push(emptyStretch(next.paragraph));
    }
  }
  const last = stretches.at(-1)!;
  last.isWhole &&= !isUnsure(region, base.length);
  last.to = region.run.to;
  for (const stretch of stretches) {
    if (isRetyped(region, stretch.places)) {
      Object.assign(stretch, { isWhole: false, isApart: false });
    }
  }
  return stretches;
}

/**
 * The stretches with those that stay a conflict grown over the ones beside them, where a side put new
 * paragraphs in between. Nothing says which of the two a new paragraph is of.
 */
function grown(stretches: readonly Stretch[], changes: Record<Side, Changes>): Stretch[] {
  const made: Stretch[] = [];
  for (const each of stretches) {
    let next = each;
    for (let last = made.at(-1); last; last = made.at(-1)) {
      const isTied = CHANGED.some((side) => changes[side].added.has(next.from));
      if (!isTied || !(last.isApart || next.isApart)) {
        break;
      }
      made.pop();
      next = { ...next, from: last.from, isApart: true };
    }
    made.push(next);
  }
  return made;
}

/**
 * What a merge makes of the splits and the joins of a region. Where one of them has no one place, the region
 * shares none, so that no conflict goes while a change beside it is lost.
 */
function breaksIn(
  region: Region,
  versions: Sides<Version>,
  tokens: Sides<readonly Token[]>,
  changes: Record<Side, Changes>,
): Found {
  const stretches = grown(stretchesIn(region, versions, tokens, changes), changes);
  const isTouched = (run: Run) =>
    CHANGED.every((side) => placesIn(run).some((place) => changes[side].changed.has(place)));
  const apart = stretches.filter((stretch) => stretch.isApart);
  const whole = stretches.filter(
    (stretch) => stretch.isWhole && !stretch.isApart && stretch.breaks.length > 0,
  );
  const isSure = stretches.every((stretch) => stretch.isWhole || stretch.isApart);
  const breaks = isSure && whole.some(isTouched) ? whole.flatMap((stretch) => stretch.breaks) : [];
  if (apart.length > 0 || breaks.length > 0) {
    return { breaks, apart };
  }
  const isAnew = CHANGED.some((side) => changes[side].rewritten.has(region.run.from));
  const same = isAnew ? undefined : breakInSame(region);
  return { breaks: same ? [same] : [], apart };
}

/** Whether a paragraph starts with a space, or ends with one. A note there is no space. */
const startsSpaced = ({ read: { text } }: ParagraphFace) =>
  text[0]?.note === undefined && /^\s/u.test(plainText(text));
const endsSpaced = ({ read: { text } }: ParagraphFace) =>
  text.at(-1)?.note === undefined && /\s$/u.test(plainText(text));

/**
 * A version with each split and join made that it does not have. A split leaves the space there where
 * the side that made it has it.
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
    const gap = gaps[side];
    if (!gap) {
      continue;
    }
    const [one, next] = gap;
    const [first, second] = gaps[by]!;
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
  /** The paragraphs of that base that stay a conflict, as a split has more than one place there. */
  apart: Run[];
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
  const tokens = {
    base: tokensOf(base.faces, cuts),
    ours: tokensOf(ours.faces, cuts),
    theirs: tokensOf(theirs.faces, cuts),
  };
  const changes = {
    ours: changesIn(base, ours, theirs),
    theirs: changesIn(base, theirs, ours),
  };
  const found = regionsIn(versions, tokens, changes).map((region) =>
    breaksIn(region, versions, tokens, changes),
  );
  const breaks = found.flatMap((each) => each.breaks);
  const apart = found.flatMap((each) => each.apart);
  if (breaks.length === 0 && apart.length === 0) {
    return undefined;
  }
  const was = withBreaks('base', versions, breaks);
  const placeOf = (paragraph: number) => {
    const at = was.spans.findIndex((spans) => spans[0]!.paragraph >= paragraph);
    return at < 0 ? was.spans.length : at;
  };
  return {
    versions: {
      base: was.text,
      ours: withBreaks('ours', versions, breaks).text,
      theirs: withBreaks('theirs', versions, breaks).text,
    },
    apart: apart.map(({ from, to }) => ({ from: placeOf(from), to: placeOf(to) })),
    inBase: ({ reason, edit, over }) => ({
      reason,
      edit: editInBase(edit, was.spans, base.faces),
      over: editInBase(over, was.spans, base.faces),
    }),
  };
}
