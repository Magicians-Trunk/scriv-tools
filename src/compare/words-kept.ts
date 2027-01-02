/**
 * The check of a merge against the words of its versions. A merge has each word that a side typed,
 * between the words that it was typed between, and none that a side took away. Where its text breaks
 * that, or the versions can be read in two ways that give two texts, the paragraphs are a conflict.
 */
import type { DocumentText } from '../document/document.ts';
import type { EditConflict } from '../edit/edit-rebase.ts';
import { sameEdit } from '../edit/edit-rebase.ts';
import { isIn } from '../edit/text-rebase.ts';
import { markupText } from '../rtf/markup.ts';
import { textTokens } from './align.ts';
import { changesOf, isByBoth, runsBetween } from './break-regions.ts';
import type { Changes, Run } from './break-regions.ts';
import type { Side } from './break-words.ts';
import { SIDES } from './page-merge.ts';
import type { Sides } from './page-merge.ts';
import type { ParagraphFace } from './paragraph-faces.ts';
import { plainText } from './text-compare.ts';
import { isWord } from './word-hunks.ts';
import { bothMade, changesTo, endsOf, wordsOf } from './words-of-both.ts';
import type { Words } from './words-of-both.ts';

const wordsIn = (texts: readonly string[]) => textTokens(texts).map((all) => all.filter(isWord));

/** The paragraphs of a version in a run, each with its words. */
function paragraphsIn(
  words: Sides<readonly string[][]>,
  side: keyof Sides<Run>,
  runs: Sides<Run>,
): Words[] {
  const textIn = (each: keyof Sides<Run>) =>
    new Set(words[each].slice(runs[each].from, runs[each].to).map((texts) => texts.join(' ')));
  const held = { base: textIn('base'), ours: textIn('ours'), theirs: textIn('theirs') };
  const { from, to } = runs[side];
  return words[side].slice(from, to).map((texts, at) => {
    const text = texts.join(' ');
    const isNew = !held.base.has(text) && held.ours.has(text) && held.theirs.has(text);
    return { texts, isNew, paragraph: from + at };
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

/** The paragraphs of the base where a merge does not hold the words of both sides, if there are any. */
function lostIn(
  faces: Sides<ParagraphFace[]>,
  merged: DocumentText,
  conflicts: readonly EditConflict[],
  apart: readonly Run[],
): Run | undefined {
  const versions = {
    base: { faces: faces.base },
    ours: { faces: faces.ours },
    theirs: { faces: faces.theirs },
  };
  const words = {
    base: wordsIn(faces.base.map(({ read }) => plainText(read.text))),
    ours: wordsIn(faces.ours.map(({ read }) => plainText(read.text))),
    theirs: wordsIn(faces.theirs.map(({ read }) => plainText(read.text))),
  };
  const changes = withoutLikes(words, changesOf(versions));
  const runs = runsBetween(versions, changes);
  if (!runs.some(({ base }) => isByBoth(base, changes))) {
    return undefined;
  }
  const text = wordsIn(merged.paragraphs.map(({ content }) => markupText(content))).flat();
  let ends = [0];
  let suspect: Run | undefined;
  for (const run of runs) {
    const isApart = apart.some(({ from, to }) => from === run.base.from && to === run.base.to);
    const own = conflicts.filter(({ edit, over }) => isIn(edit, run.base) || isIn(over, run.base));
    // A choice of a side says nothing between an edit and the same one.
    if (!isApart && own.some(({ edit, over }) => sameEdit(edit, over))) {
      return run.base;
    }
    const isHeld = isApart || own.length > 0;
    if (isHeld) {
      const first = Math.min(...ends);
      ends = Array.from({ length: text.length - first + 1 }, (_, at) => first + at);
      suspect = undefined;
    } else {
      suspect = isByBoth(run.base, changes) ? run.base : suspect;
      const [was, mine, theirs] = SIDES.map((side) => paragraphsIn(words, side, run));
      const readings = [false, true].map((isLast) => {
        const steps = bothMade(
          wordsOf(was!),
          changesTo(was!, mine!, changes.ours, isLast),
          changesTo(was!, theirs!, changes.theirs, isLast),
        );
        return new Set(steps?.reduce((starts, step) => endsOf(text, starts, step), ends));
      });
      ends = [...readings[0]!].filter((end) => readings[1]!.has(end));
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

/** A merge of a document: its text, and what stays in conflict. */
interface Merged {
  document: DocumentText;
  conflicts: EditConflict[];
  refused?: string;
}

/**
 * Merges the versions, and again with each run of paragraphs held apart where the merge lost, moved or
 * brought back a word with no conflict.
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
    const lost =
      merged.refused === undefined
        ? lostIn(faces, merged.document, merged.conflicts, apart)
        : undefined;
    if (!lost) {
      return { merged, apart };
    }
    apart = [...apart, lost];
    merged = await merge(apart);
  }
}
