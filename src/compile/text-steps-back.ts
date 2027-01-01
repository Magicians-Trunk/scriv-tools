/**
 * The compile's text steps run back: from a piece of compiled text to the text before the steps.
 * A step that runs one way only leaves the text as it is. The replacements run back in two ways.
 *
 * - The uncompile holds the compile of the project as committed, whose marks say what each row
 *   wrote (`foundText`, `foundNow`). Only that text turns back into what the row found. The same
 *   text that the source held, or that a person typed in the file, stays as written.
 * - The classification reads a file that no compile of the project wrote. There a row turns its
 *   text back wherever that text is (`textStepsBack`).
 *
 * In both, a row whose text a later row changes does not run back, since its text never reaches
 * the output.
 */
import { alignWords } from '../compare/align.ts';
import type { WordHunk } from '../compare/align.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { marksOf } from '../rtf/mark-index.ts';
import type { BlockPlace } from './compiled-changes.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { wholeWordSource } from '../project/search-query.ts';
import { literalPattern } from './literal-pattern.ts';
import { feeds } from './replacement-feeds.ts';
import { rowLoss, textComesBack } from './replacements.ts';
import type { Replacement } from './replacements.ts';
import { replacementsOf } from './text-steps.ts';
import type { TextStepName } from './text-steps.ts';

/** The text steps that run replacements, which run back. */
export const REPLACEMENT_STEPS: readonly TextStepName[] = [
  'project-replacements',
  'format-replacements',
];

/**
 * The rows of a list that run back: those whose text comes back, if not its capitals, and reaches
 * the output with no later row that changes it.
 */
const runningBack = (rows: readonly Replacement[]) =>
  rows.filter(
    (row, at) =>
      !row.ignore &&
      textComesBack(rowLoss(row)) &&
      !rows.slice(at + 1).some((later) => feeds(row, later)),
  );

/** One replacement row run back: the pattern of its text, and what each match turns back into. */
export interface RowBack {
  /** The row's text, in each form that the row writes, as a global pattern. */
  pattern: RegExp;
  /** What a match turns back into. */
  back: (found: string) => string;
  /** The length of the longest text that the pattern matches. */
  longest: number;
}

/**
 * One replacement row run back. Its text becomes what it found. A row that matches any capitals
 * writes its text in capitals where the match was in capitals, so its text in capitals becomes
 * what it found in capitals. A Whole Word row wrote its text only where the text around the match
 * bounds a word, and that text stays, so the row turns back its text only where it stands so.
 */
function rowBack(row: Replacement): RowBack {
  const capitals = row.with.toUpperCase();
  const both = !row.caseSensitive && capitals !== row.with;
  const texts = both ? [row.with, capitals] : [row.with];
  const forms = texts.map((form) => literalPattern(form, false));
  const source = forms.map((form) => form.source).join('|');
  return {
    pattern: new RegExp(row.wholeWord ? wholeWordSource(source) : source, `g${forms[0]!.flags}`),
    back: (found) => (both && found === capitals ? row.replace.toUpperCase() : row.replace),
    longest: Math.max(...texts.map((text) => text.length)),
  };
}

/** Runs one row back over a text, in one pass. */
const passBack = (text: string, { pattern, back }: RowBack) => text.replace(pattern, back);

/**
 * A list of replacements run back: each row that can run back, from the last to the first, so
 * that each one sees the text that the rows after it found.
 *
 * @param text - The text after the replacements.
 * @param rows - The replacements, in the order they run.
 * @returns The text before the replacements, where the rows can give it.
 */
export function replacementsBack(text: string, rows: readonly Replacement[]): string {
  return runningBack(rows).map(rowBack).reduceRight(passBack, text);
}

/**
 * The replacement rows of the text steps of `chain` that run back, in the order they run back:
 * from the last step to the first, and in each step from the last row to the first.
 *
 * @param chain - The text steps that ran, in order.
 * @param model - The model, whose replacements the steps read.
 * @returns Each row that runs back, as one pass over the text.
 */
export function rowsBack(chain: readonly TextStepName[], model: ScrivenerModel): RowBack[] {
  return chain
    .filter((step) => REPLACEMENT_STEPS.includes(step))
    .flatMap((step) => runningBack(replacementsOf(step, model)).map(rowBack))
    .toReversed();
}

/**
 * Runs the text steps of `chain` back on one piece of compiled text, from the last to the first.
 * The replacements run back where their rows can. The placeholders and the punctuation run one way
 * only, so they leave the text as it is.
 *
 * @param text - The piece's text after the steps.
 * @param chain - The text steps that ran, in order.
 * @param model - The model, whose replacements the steps read.
 * @returns The piece's text before the steps, where the steps can give it.
 */
export function textStepsBack(
  text: string,
  chain: readonly TextStepName[],
  model: ScrivenerModel,
): string {
  return rowsBack(chain, model).reduce(passBack, text);
}

/** An edit of a text: where the old text goes, and what takes its place. */
export interface TextEdit extends BlockPlace {
  /** The text that goes there. */
  text: string;
}

/**
 * Text with each edit made, each in place of the old text from `start` to `end`. Edits at one
 * place go in in their order.
 */
export function edited(text: string, edits: readonly TextEdit[]): string {
  // The text past `from`, with its edits made. No edit copies the text before it.
  let done = '';
  let from = text.length;
  for (const { start, end, text: put } of edits
    .toReversed()
    .toSorted((a, b) => b.start - a.start)) {
    done = put + (end <= from ? text.slice(end, from) + done : done.slice(end - from));
    from = start;
  }
  return text.slice(0, from) + done;
}

/**
 * What each replacement row found, as edits of the text that the rows wrote in a place of the
 * compiled text, by their places in that place.
 */
export function foundEdits(marked: BoundText, place: BlockPlace): TextEdit[] {
  return marksOf(marked)
    .of('replaced')
    .startingIn({ start: place.start, end: place.end + 1 })
    .filter(({ end }) => end <= place.end)
    .map(({ start, end, was }) => ({
      start: start - place.start,
      end: end - place.start,
      text: was,
    }));
}

/**
 * A place of the compiled text, with what each replacement row found in the place of what it
 * wrote there.
 *
 * @param marked - The compile at the last commit, with its marks.
 * @param place - The place.
 * @returns The place's text before the replacements, where the rows can give it.
 */
export const foundText = (marked: BoundText, place: BlockPlace): string =>
  edited(marked.text.slice(place.start, place.end), foundEdits(marked, place));

/** Whether changed words are in a stretch of the old text, not only beside it. */
const changes = (hunk: WordHunk, { start, end }: BlockPlace) =>
  hunk.start < end && start < hunk.end;

/** Where the old text at `at`, which no hunk changes, is in the new text. */
export function nowAt(hunks: readonly WordHunk[], at: number): number {
  const before = hunks.findLast((hunk) => hunk.end <= at);
  return before === undefined ? at : at - before.end + before.nowEnd;
}

/** Where words that start at `at` in an old text start in the new one. */
export const startNow = (hunks: readonly WordHunk[], at: number) =>
  hunks.find(({ start, end }) => start <= at && at < end)?.nowStart ?? nowAt(hunks, at);

/**
 * The text that took a place of the compiled text, with what each replacement row found in the
 * place of what it wrote there, where the change left that text as it was. Words that the change
 * brought stay as written, though a row writes the same ones.
 *
 * @param marked - The compile at the last commit, with its marks.
 * @param place - The place in the compile at the last commit.
 * @param now - The text that stands there now.
 * @returns The new text before the replacements, where the rows can give it.
 */
export function foundNow(marked: BoundText, place: BlockPlace, now: string): string {
  const hunks = alignWords(marked.text.slice(place.start, place.end), now);
  const kept = foundEdits(marked, place).filter(
    (edit) => !hunks.some((hunk) => changes(hunk, edit)),
  );
  return edited(
    now,
    kept.map(({ start, end, text }) => {
      const from = nowAt(hunks, start);
      return { start: from, end: from + end - start, text };
    }),
  );
}

/** Changed words as edits of the old text, each with its words of the new text. */
const editsOf = (hunks: readonly WordHunk[], text: string): TextEdit[] =>
  hunks.map(({ start, end, nowStart, nowEnd }) => ({
    start,
    end,
    text: text.slice(nowStart, nowEnd),
  }));

/**
 * Whether two changes of one text meet. Words that each side puts in at one place stand in the
 * place of the same text, so they meet too.
 */
const meets = (a: WordHunk, b: WordHunk) =>
  changes(a, b) || (a.start === b.start && a.start === a.end && b.start === b.end);

/**
 * The committed words with a change to their compiled text made. A step that runs one way only
 * makes the compiled text read otherwise, such as a curly quote made plain. Such words stay as
 * committed where the change did not touch them, and take the change's words where it did.
 *
 * @param was - The text at the last commit, run back.
 * @param held - The words that the project held then.
 * @param now - The text now, run back.
 * @returns The words, with the change made.
 */
export function keptWords(was: string, held: string, now: string): string {
  const changed = alignWords(was, now);
  const kept = alignWords(was, held).filter((hunk) => !changed.some((each) => meets(each, hunk)));
  return edited(was, [...editsOf(changed, now), ...editsOf(kept, held)]);
}
