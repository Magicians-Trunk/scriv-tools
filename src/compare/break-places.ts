/**
 * The one place that a split or a join of one side has in every version of a merge, and the conflict
 * where the other side typed text there that can go in more than one place.
 */
import { runsOn } from '../rtf/markup.ts';
import type { Region } from './break-regions.ts';
import { CHANGED, endsBetween } from './break-words.ts';
import type { Gap, Side, Token, Version } from './break-words.ts';
import type { Sides } from './page-merge.ts';

/** A split or a join of paragraphs by one side. */
export interface Break {
  /** The place in each version. None in the base where both sides have the same words, and it has others. */
  gaps: Partial<Sides<Gap>>;
  by: Side;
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
 *
 * @param isBoth - Whether the merge takes the text of both sides in a conflict. Then a split is none where
 *   one side alone typed, as the text of that side goes in whole.
 */
export function breakAt(
  versions: Sides<Version>,
  tokens: Sides<readonly Token[]>,
  gaps: Sides<Gap>,
  isBoth: boolean,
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
  if (isBoth && !(typed && beside)) {
    return { gaps, by: typed && isBreak(other) ? other : by };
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
export function breakInSame({ tokens: { base, ours, theirs }, run }: Region): Break | undefined {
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
