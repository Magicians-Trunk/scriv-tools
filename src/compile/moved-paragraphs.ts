/**
 * The paragraphs that move from one place of a compiled file to another: from one item to another,
 * or into a new document. A move has two halves: the change that takes the paragraph out of its
 * place, and the change that puts it in at the other. Both map back, or neither does. With one
 * alone, the project would lose the paragraph, or hold it twice.
 */
import type { BoundText } from '../rtf/bound-text.ts';
import { changedStretches } from '../compare/align.ts';
import type { UnsureMove } from './change-set.ts';
import { ofItem, ownerOf } from './compiled-changes.ts';
import type { BlockPlace, CompiledChange } from './compiled-changes.ts';
import type { RunBack } from './item-back.ts';
import { isRefused } from './moved-notes.ts';
import type { NoMapBack } from './no-map-back.ts';
import { wordsOf } from './placeholder-traces.ts';
import { readingsOf, startsLine } from './read-back.ts';

/** The halves of moves that must stay out too, since the other half of each can't map back. */
export interface PartedMoves {
  /** The items whose text gives or takes such a paragraph, each with why it stays out. */
  items: Map<string, NoMapBack[]>;
  /**
   * The places in the file now of the changes whose new document takes such a paragraph, each with
   * why it stays out.
   */
  documents: Map<number, NoMapBack[]>;
  /** The pairs of paragraphs among them that may be one move, or two changes. */
  unsure: UnsureMove[];
}

/** Whether two pairs of a file's paragraphs read the same, so one answer holds for both. */
export const sameMove = (one: UnsureMove, other: UnsureMove): boolean =>
  one.file === other.file && one.was === other.was && one.now === other.now;

/**
 * Why a new document stays out that takes a paragraph whose other half can't map back: what
 * `parted` gives for the places of its changes in the file now. Nothing for any other.
 */
export const partedReasons = (
  changes: readonly CompiledChange[],
  parted: ReadonlyMap<number, NoMapBack[]>,
): NoMapBack[] => changes.flatMap(({ now }) => (now && parted.get(now.start)) ?? []);

/** The share of the longer paragraph's words from which two paragraphs may be one that moved. */
const LIKE_SHARE = 0.8;

/**
 * Whether two readings differ, and share most of their words in the same order, so that a person
 * must say whether they are one paragraph.
 */
export function mayBeOne(was: string, now: string): boolean {
  const [before, after] = [wordsOf(was), wordsOf(now)];
  const shared = changedStretches(before, after, () => 1).reduce(
    (left, { start, end }) => left - (end - start),
    before.length,
  );
  return was !== now && shared / Math.max(before.length, after.length) >= LIKE_SHARE;
}

/** The readings of the paragraphs that a change took out of its place, and of those it put there. */
interface Moving {
  change: CompiledChange;
  went: string[];
  came: string[];
}

/** What a change takes out and puts in, by the readings of its paragraphs before and after it. */
function movingOf(
  back: RunBack,
  marked: BoundText,
  markdown: string,
  change: CompiledChange,
): Moving {
  const { was, now } = change;
  const readingsIn = (text: string, { start, end }: BlockPlace) =>
    readingsOf(back, text.slice(start, end), !startsLine(text, start));
  const before = was === undefined ? [] : readingsIn(marked.text, was);
  const after = now === undefined ? [] : readingsIn(markdown, now);
  return {
    change,
    went: before.filter((reading) => !after.includes(reading)),
    came: after.filter((reading) => !before.includes(reading)),
  };
}

/** Where the text of a change goes: its new document, by its place, or else its item. */
const homeOf = (change: CompiledChange, made: ReadonlyMap<CompiledChange, number>) =>
  made.has(change) ? made.get(change) : ownerOf(change.part);

/**
 * Whether a half stays out, with no fix that a person can pick: its item's text can't map back,
 * or no new document takes it.
 */
function staysOut(
  change: CompiledChange,
  noMapBack: ReadonlyMap<CompiledChange, NoMapBack[]>,
  made: ReadonlyMap<CompiledChange, number>,
): boolean {
  if (made.has(change)) {
    return false;
  }
  const item = ownerOf(change.part);
  return [...noMapBack].some(
    ([each, reasons]) => ofItem(each, item!) && each.part.kind !== 'title' && isRefused(reasons),
  );
}

/**
 * Where the new document that a change makes starts in the file now, or nothing where the change makes
 * none. A paragraph that the document takes out of an item has no place now, so it goes by the others.
 */
function madeAt(
  made: ReadonlyMap<CompiledChange, number>,
  change: CompiledChange,
): number | undefined {
  const at = made.get(change);
  const maker = [...made].find(([each, document]) => document === at && each.now !== undefined);
  return maker?.[0].now!.start;
}

/** Puts a half that maps back among those that must stay out, with why. */
function keepOut(
  parted: PartedMoves,
  change: CompiledChange,
  made: ReadonlyMap<CompiledChange, number>,
  why: NoMapBack[],
): void {
  const at = madeAt(made, change);
  if (at !== undefined) {
    parted.documents.set(at, why);
  } else {
    parted.items.set(ownerOf(change.part)!, why);
  }
}

/** Whether a half stays out already, for a paragraph that moved for sure. */
function staysParted(
  parted: PartedMoves,
  change: CompiledChange,
  made: ReadonlyMap<CompiledChange, number>,
): boolean {
  const at = madeAt(made, change);
  return at === undefined ? parted.items.has(ownerOf(change.part)!) : parted.documents.has(at);
}

/**
 * The new documents that take a block out of an item whose text can't map back, each by the place
 * in the file now of a change that makes it.
 */
function takenFromRefused(
  takers: ReadonlyMap<CompiledChange, number>,
  noMapBack: ReadonlyMap<CompiledChange, NoMapBack[]>,
  made: ReadonlyMap<CompiledChange, number>,
): number[] {
  const makers = [...made].filter(([{ now }]) => now !== undefined);
  return [...takers].flatMap(([block, at]) => {
    const maker = makers.find(([, document]) => document === at);
    return maker !== undefined && staysOut(block, noMapBack, made) ? [maker[0].now!.start] : [];
  });
}

/** What tells the halves of a file's moves, and which of them stay out. */
interface Halves {
  noMapBack: ReadonlyMap<CompiledChange, NoMapBack[]>;
  made: ReadonlyMap<CompiledChange, number>;
}

/**
 * The half that maps back of each move that has one half refused. A move is a paragraph that one
 * change takes out and another, of another item or new document, puts in, as `pairs` finds them.
 */
function lonelyHalves<T>(
  moving: readonly Moving[],
  { noMapBack, made }: Halves,
  pairs: (went: readonly string[], came: readonly string[]) => T[],
): { half: CompiledChange; pairs: T[] }[] {
  return moving.flatMap((from) => {
    const home = homeOf(from.change, made);
    const refused = staysOut(from.change, noMapBack, made);
    return moving
      .filter(({ change }) => homeOf(change, made) !== home)
      .filter(({ change }) => staysOut(change, noMapBack, made) !== refused)
      .map((to) => ({ half: refused ? to.change : from.change, pairs: pairs(from.went, to.came) }))
      .filter((each) => each.pairs.length > 0);
  });
}

/**
 * The halves of the paragraphs that moved between two items, or into a new document, whose other
 * half can't map back. A paragraph moves where one change takes it out and another, of another
 * item or new document, puts in one with the same words. Where the two share most of their words
 * but differ, nobody can tell whether it is a move, so each such pair is unsure, and its half
 * stays out too, unless the person said that the pair is two changes. A new document also takes
 * the blocks after its heading out of the item it follows, as `takers` gives them.
 *
 * @param back - What runs the compile at the last commit back.
 * @param file - The file now, by its path, and the pairs in it that are two changes.
 * @param marked - The compile at the last commit, with its marks.
 * @param markdown - The compiled file now.
 * @param changes - The file's changes.
 * @param noMapBack - Why each change that cannot map back cannot.
 * @param made - The new document that each change makes, by its place, where one does.
 * @param takers - The new document that takes each block out of the item it follows, by its place.
 */
export function partedMoves(
  back: RunBack,
  { file, twoChanges }: { file: string; twoChanges: readonly UnsureMove[] },
  marked: BoundText,
  markdown: string,
  changes: readonly CompiledChange[],
  noMapBack: ReadonlyMap<CompiledChange, NoMapBack[]>,
  made: ReadonlyMap<CompiledChange, number>,
  takers: ReadonlyMap<CompiledChange, number>,
): PartedMoves {
  const parted: PartedMoves = {
    items: new Map(),
    documents: new Map(
      takenFromRefused(takers, noMapBack, made).map((at) => [at, [{ reason: 'paragraph-half' }]]),
    ),
    unsure: [],
  };
  const moving = changes
    .filter(({ part: { kind } }) => kind === 'text')
    .map((change) => movingOf(back, marked, markdown, change));
  const halves = { noMapBack, made };
  const moved = lonelyHalves(moving, halves, (went, came) =>
    came.filter((reading) => went.includes(reading)),
  );
  for (const { half } of moved) {
    keepOut(parted, half, made, [{ reason: 'paragraph-half' }]);
  }
  const unsure = lonelyHalves(moving, halves, (went, came) =>
    went.flatMap((was) =>
      came.filter((now) => mayBeOne(was, now)).map((now) => ({ file, was, now })),
    ),
  );
  for (const { half, pairs } of unsure) {
    const open = pairs.filter((pair) => !twoChanges.some((each) => sameMove(each, pair)));
    if (open.length > 0 && !staysParted(parted, half, made)) {
      parted.unsure.push(...open);
      keepOut(
        parted,
        half,
        made,
        open.map(({ was, now }) => ({ reason: 'maybe-moved', was, now })),
      );
    }
  }
  return parted;
}
