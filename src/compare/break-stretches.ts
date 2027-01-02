/**
 * The splits and the joins that a merge shares, of each run of paragraphs that they tie together. A run
 * shares all of them or none.
 */
import { breakAt, breakInSame } from './break-places.ts';
import type { Break } from './break-places.ts';
import { placesIn } from './break-regions.ts';
import type { Changes, Region, Run } from './break-regions.ts';
import { CHANGED, endsBetween } from './break-words.ts';
import type { Gap, Side, Token, Version } from './break-words.ts';
import type { Sides } from './page-merge.ts';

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
  /** The paragraphs of the base beside those splits and joins. */
  broken: number[];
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
  broken: [],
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
  isBoth: boolean,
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
      const made = breakAt(versions, tokens, gaps, isBoth);
      const isAnew = CHANGED.some((side) =>
        gaps.base.some(({ paragraph }) => changes[side].rewritten.has(paragraph)),
      );
      stretch.isApart ||= made === 'conflict';
      stretch.isWhole &&= made !== undefined && !isAnew;
      stretch.places.push(place);
      stretch.broken.push(...gaps.base.map(({ paragraph }) => paragraph));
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

/** Whether one of the sides left a paragraph as it was, so that no change there can conflict. */
const isOneSided = (paragraph: number, changes: Record<Side, Changes>): boolean =>
  CHANGED.some((side) => changes[side].same.has(paragraph));

/**
 * Whether new paragraphs of a side between two stretches can be of both. They are of the one that stays a
 * conflict, where one side alone changed the paragraph beside them in the other one, and has it still.
 */
function isTied(above: Stretch, below: Stretch, changes: Record<Side, Changes>): boolean {
  const { from } = below;
  const isOfBoth =
    (above.isApart || !isOneSided(from - 1, changes)) &&
    (below.isApart || !isOneSided(from, changes));
  return CHANGED.some((side) => {
    const { added, gone } = changes[side];
    return added.has(from) && (isOfBoth || gone.has(from - 1) || gone.has(from));
  });
}

/**
 * The paragraphs of a stretch that stay a conflict. A paragraph at its edge that one side alone changed,
 * with no split or join, is none of them.
 */
function apartIn({ from, to, broken }: Stretch, changes: Record<Side, Changes>): Run {
  const isFree = (paragraph: number) =>
    isOneSided(paragraph, changes) &&
    !broken.includes(paragraph) &&
    CHANGED.every((side) => !changes[side].gone.has(paragraph));
  const held = placesIn({ from, to }).filter((paragraph) => !isFree(paragraph));
  return { from: held[0]!, to: held.at(-1)! + 1 };
}

/**
 * The stretches with those that stay a conflict grown over the ones beside them, where a side put new
 * paragraphs in between, and nothing says which of the two a new paragraph is of.
 */
function grown(stretches: readonly Stretch[], changes: Record<Side, Changes>): Stretch[] {
  const made: Stretch[] = [];
  for (const each of stretches) {
    let next = each;
    for (let last = made.at(-1); last; last = made.at(-1)) {
      if (!(last.isApart || next.isApart) || !isTied(last, next, changes)) {
        break;
      }
      made.pop();
      next = {
        ...next,
        from: last.from,
        broken: [...last.broken, ...next.broken],
        isApart: true,
      };
    }
    made.push(next);
  }
  return made;
}

/**
 * What a merge makes of the splits and the joins of a region. Where one of them has no one place, the region
 * shares none, so that no conflict goes while a change beside it is lost.
 */
export function breaksIn(
  region: Region,
  versions: Sides<Version>,
  tokens: Sides<readonly Token[]>,
  changes: Record<Side, Changes>,
  isBoth: boolean,
): Found {
  const stretches = grown(stretchesIn(region, versions, tokens, changes, isBoth), changes);
  const isTouched = (run: Run) =>
    CHANGED.every((side) => placesIn(run).some((place) => changes[side].changed.has(place)));
  const apart = stretches
    .filter((stretch) => stretch.isApart)
    .map((stretch) => apartIn(stretch, changes));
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
