/**
 * The check of a merge against the words of its versions. A merge has each word that a side typed,
 * between the words that it was typed between, and none that a side took away. Where its text breaks
 * that, or the versions can be read in two ways that give two texts, the paragraphs are a conflict.
 */
import type { DocumentText } from '../document/document.ts';
import type { DocumentEdit } from '../edit/editable.ts';
import type { EditConflict } from '../edit/edit-rebase.ts';
import { sameEdit } from '../edit/edit-rebase.ts';
import { isIn } from '../edit/text-rebase.ts';
import { markupText } from '../rtf/markup.ts';
import { textTokens } from './align.ts';
import { changesOf, isByBoth, runsBetween } from './break-regions.ts';
import type { Changes, Run } from './break-regions.ts';
import { CHANGED } from './break-words.ts';
import type { Side } from './break-words.ts';
import { SIDES } from './page-merge.ts';
import type { Sides } from './page-merge.ts';
import type { ParagraphFace } from './paragraph-faces.ts';
import { plainText } from './text-compare.ts';
import { isWord } from './word-hunks.ts';
import { endsOf, endsOfBoth, hasRun, isFixed, withEnds } from './words-of-both.ts';
import type { Words } from './words-of-both.ts';

/** The words and marks of each text, without the space between them. */
const piecesIn = (texts: readonly string[]) =>
  textTokens(texts).map((all) => all.filter((piece) => piece.trim() !== ''));

const onlyWords = (pieces: readonly string[][]) => pieces.map((all) => all.filter(isWord));

/** The words and marks of each paragraph of the three versions, and what the sides did. */
interface Read {
  pieces: Sides<readonly string[][]>;
  changes: Record<Side, Changes>;
}

/**
 * The paragraphs of a version in a run, each with its words. One that both sides have is new where one of
 * them has it beside those of the base, and the base has no such words in a row, so that no side cut it
 * from one there.
 */
function paragraphsIn(
  { pieces, changes }: Read,
  side: keyof Sides<Run>,
  runs: Sides<Run>,
): Words[] {
  const inRun = (each: keyof Sides<Run>) => pieces[each].slice(runs[each].from, runs[each].to);
  const textsIn = (each: Side) => new Set(inRun(each).map((texts) => texts.join(' ')));
  const putIn = (each: Side) =>
    inRun(each).flatMap((texts, at) =>
      changes[each].put.has(runs[each].from + at) ? [texts.join(' ')] : [],
    );
  const [ours, theirs] = [textsIn('ours'), textsIn('theirs')];
  const put = new Set(CHANGED.flatMap(putIn));
  return inRun(side).map((texts) => {
    const text = texts.join(' ');
    const isInBoth = put.has(text) && ours.has(text) && theirs.has(text);
    return { texts, isNew: isInBoth && !inRun('base').some((each) => hasRun(each, texts)) };
  });
}

/** What a side did, where a paragraph with the words of another one is none that reads the same. */
function withoutLikes(words: Sides<readonly string[][]>, changes: Record<Side, Changes>) {
  const texts = SIDES.map((side) => words[side].map((all) => all.join(' ')));
  const counts = texts.map((all) => Map.groupBy(all, (text) => text));
  const isSure = (at: number) => {
    const text = texts[0]![at]!;
    return text === '' || counts.every((count) => count.get(text)?.length === 1);
  };
  const sure = (side: Side) => ({
    ...changes[side],
    same: new Map([...changes[side].same].filter(([at]) => isSure(at))),
  });
  return { ours: sure('ours'), theirs: sure('theirs') };
}

const facesIn = ({ base, ours, theirs }: Sides<ParagraphFace[]>) => ({
  base: { faces: base },
  ours: { faces: ours },
  theirs: { faces: theirs },
});

const piecesByParagraph = ({ base, ours, theirs }: Sides<ParagraphFace[]>) => ({
  base: piecesIn(base.map(({ read }) => plainText(read.text))),
  ours: piecesIn(ours.map(({ read }) => plainText(read.text))),
  theirs: piecesIn(theirs.map(({ read }) => plainText(read.text))),
});

const wordsOf = ({ base, ours, theirs }: Sides<readonly string[][]>) => ({
  base: onlyWords(base),
  ours: onlyWords(ours),
  theirs: onlyWords(theirs),
});

const isEmpty = (runs: Sides<Run>) => SIDES.every((side) => runs[side].from === runs[side].to);

/** Two runs of every version as one, with what is between them. */
const spanOf = (one: Sides<Run>, other: Sides<Run>): Sides<Run> => ({
  base: { from: one.base.from, to: other.base.to },
  ours: { from: one.ours.from, to: other.ours.to },
  theirs: { from: one.theirs.from, to: other.theirs.to },
});

/**
 * The runs of changed paragraphs, with two as one where the paragraph between them is no fixed point: it
 * can as well be another one with the same words.
 */
function sureRuns(read: Read, runs: readonly Sides<Run>[]): Sides<Run>[] {
  const made: Sides<Run>[] = [];
  for (const run of runs) {
    const last = made.at(-1);
    const whole = last && !(isEmpty(last) && isEmpty(run)) ? spanOf(last, run) : undefined;
    const isOne =
      whole !== undefined &&
      CHANGED.some(
        (side) =>
          !isFixed(
            paragraphsIn(read, 'base', whole),
            paragraphsIn(read, side, whole),
            last!.base.to - last!.base.from,
            last![side].to - last![side].from,
          ),
      );
    if (isOne) {
      made.pop();
    }
    made.push(isOne ? whole : run);
  }
  return made;
}

/** Whether a run is in one of some others. */
const isWithin = (run: Run, others: readonly Run[]) =>
  others.some(({ from, to }) => from <= run.from && run.to <= to);

/** The paragraphs of the base where a merge does not hold the words of both sides, if there are any. */
function lostIn(
  faces: Sides<ParagraphFace[]>,
  merged: DocumentText,
  partly: readonly DocumentEdit[],
): Run | undefined {
  const versions = facesIn(faces);
  const pieces = piecesByParagraph(faces);
  const words = wordsOf(pieces);
  const changes = withoutLikes(words, changesOf(versions));
  const runs = sureRuns({ pieces, changes }, runsBetween(versions, changes));
  if (!runs.some(({ base }) => isByBoth(base, changes))) {
    return undefined;
  }
  const text = withEnds(
    onlyWords(piecesIn(merged.paragraphs.map(({ content }) => markupText(content)))),
  );
  let ends = [0];
  let suspect: Run | undefined;
  for (const run of runs) {
    if (partly.some((edit) => isIn(edit, run.base))) {
      const first = Math.min(...ends);
      ends = Array.from({ length: text.length - first + 1 }, (_, at) => first + at);
      suspect = undefined;
    } else {
      suspect = isByBoth(run.base, changes) ? run.base : suspect;
      ends = endsOfBoth(text, ends, {
        base: paragraphsIn({ pieces, changes }, 'base', run),
        ours: paragraphsIn({ pieces, changes }, 'ours', run),
        theirs: paragraphsIn({ pieces, changes }, 'theirs', run),
      });
    }
    const after = words.base[run.base.to];
    ends = after
      ? endsOf(text, ends, { one: after, other: [] })
      : ends.filter((end) => end === text.length);
    if (ends.length === 0) {
      return suspect;
    }
  }
  return undefined;
}

/** How many times a text has each word. */
const countsOf = (words: readonly string[][]) => Map.groupBy(words.flat(), (word) => word);

/**
 * The words that a part of a change has more often than the version before it and the one after it, or
 * less often than both. A conflict then kept out one half of a move, a split or a join.
 */
function tornBetween(
  was: readonly string[][],
  now: readonly string[][],
  part: readonly string[][],
): Set<string> {
  const [before, after, held] = [countsOf(was), countsOf(now), countsOf(part)];
  const words = [...new Set([...before.keys(), ...after.keys(), ...held.keys()])];
  return new Set(
    words.filter((word) => {
      const [one, other, count] = [before, after, held].map((each) => each.get(word)?.length ?? 0);
      return count! > Math.max(one!, other!) || count! < Math.min(one!, other!);
    }),
  );
}

/**
 * The changed paragraphs of a conflict that settles nothing by a choice of a side: one between an edit
 * and the same one of ours, or one that keeps out a half of a change.
 */
function halfIn(
  faces: Sides<ParagraphFace[]>,
  held: Record<Side, ParagraphFace[]>,
  met: readonly EditConflict[],
  apart: readonly Run[],
): Run | undefined {
  if (met.length === 0) {
    return undefined;
  }
  const words = wordsOf(piecesByParagraph(faces));
  const part = wordsOf(piecesByParagraph({ base: faces.base, ...held }));
  const torn = CHANGED.flatMap((side) => [...tornBetween(words.base, words[side], part[side])]);
  const versions = facesIn(faces);
  const isHalf = (run: Sides<Run>) => {
    const own = met.filter(({ edit }) => isIn(edit, run.base));
    const texts = SIDES.flatMap((side) => words[side].slice(run[side].from, run[side].to).flat());
    return (
      own.some(({ edit, over }) => sameEdit(edit, over)) ||
      (own.length > 0 && torn.some((word) => texts.includes(word)))
    );
  };
  return runsBetween(versions, changesOf(versions)).find(
    (run) => !isWithin(run.base, apart) && isHalf(run),
  )?.base;
}

/** A merge of a document, and what it has of each side. */
interface Merged {
  document: DocumentText;
  /** Each conflict of it, also one that a choice settled. */
  met: readonly EditConflict[];
  /** Each side without its edits that a conflict kept out. None where there is nothing to check. */
  held?: Record<Side, ParagraphFace[]> | undefined;
  /** The edits of theirs of which it has a part. */
  partly: readonly DocumentEdit[];
}

/**
 * Merges the versions, and again with each run of paragraphs held apart where the merge lost, moved or
 * brought back a word. A choice of a side says nothing between an edit and the same one, so the
 * paragraphs of such a conflict are held apart too.
 *
 * @param faces - The paragraphs of each version.
 * @param given - The runs of the base that stay a conflict in any case.
 * @param merge - Merges the versions, where each change of theirs in some runs is a conflict.
 * @returns The merge, and the runs that stay a conflict in it.
 */
export async function withWordsKept<T extends Merged>(
  faces: Sides<ParagraphFace[]>,
  given: readonly Run[],
  merge: (apart: readonly Run[]) => Promise<T>,
): Promise<{ merged: T; apart: readonly Run[] }> {
  let apart = given;
  let merged = await merge(apart);
  for (;;) {
    const { document, met, held, partly } = merged;
    if (!held) {
      return { merged, apart };
    }
    const lost =
      halfIn(faces, held, met, apart) ?? lostIn({ base: faces.base, ...held }, document, partly);
    if (!lost || isWithin(lost, apart)) {
      return { merged, apart };
    }
    apart = [...apart, lost];
    merged = await merge(apart);
  }
}
