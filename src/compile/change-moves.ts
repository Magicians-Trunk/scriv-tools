/** Whether some words of one change may have moved to another, where each change is two texts. */
import { movesBetween, phrasesBetween } from './moved-words.ts';
import type { Phrase } from './moved-words.ts';

/** A change, by the text before it and after it. */
export interface TextChange {
  /** The text that went. None where the change takes nothing out. */
  before?: string | undefined;
  /** The text that came. None where the change puts nothing in. */
  after?: string | undefined;
}

/** The phrases that a change takes out and puts in. */
export type MovingPhrases = Record<'went' | 'came', Phrase[]>;

/** The phrases that a change takes out and puts in. */
export const movingPhrases = ({ before = '', after = '' }: TextChange): MovingPhrases =>
  phrasesBetween(before, after);

/** No word of a change by itself says that it moved: the uncompile asks where one does. */
const NO_STRAY: ReadonlySet<string> = new Set();

/** The moves of some words from one change to the other, and back. */
const movesOf = (one: MovingPhrases, other: MovingPhrases) => [
  ...movesBetween(one.went, other.came, NO_STRAY),
  ...movesBetween(other.went, one.came, NO_STRAY),
];

/** Whether some words of one change may have moved to the other, or back. */
export const mayShareMove = (one: MovingPhrases, other: MovingPhrases): boolean =>
  movesOf(one, other).length > 0;

/** Whether words of one change moved to the other, or back, for sure. */
const sharesMove = (one: MovingPhrases, other: MovingPhrases): boolean =>
  movesOf(one, other).some(({ isSure }) => isSure);

/** Each phrase with the change that it is of, by a word that finds it. */
type ByWord = Map<string, Set<number>>;

function putAt(byWord: ByWord, word: string, at: number): void {
  const held = byWord.get(word) ?? new Set();
  byWord.set(word, held.add(at));
}

const wordsIn = ({ run }: Phrase) => run.trim().split(' ');

/**
 * The changes that hold the two halves of a move for sure: a run of words that one of them takes out
 * stands whole where the other puts words in.
 *
 * @returns Each pair, by the places of the two changes in `changes`.
 * @example
 * ```ts
 * sureMoves([{ before: 'It goes from here' }, { after: 'It goes from here' }]); // [[0, 1]]
 * ```
 */
export function sureMoves(changes: readonly TextChange[]): [number, number][] {
  const moving = changes.map(movingPhrases);
  // One of two such phrases holds the first word of the other, which finds the changes to compare.
  const byWord: ByWord = new Map();
  const byFirst: ByWord = new Map();
  for (const [at, { came }] of moving.entries()) {
    for (const words of came.map(wordsIn)) {
      putAt(byFirst, words[0]!, at);
      words.forEach((word) => putAt(byWord, word, at));
    }
  }
  const pairs = new Map<string, [number, number]>();
  for (const [at, one] of moving.entries()) {
    const beside = new Set(
      one.went
        .map(wordsIn)
        .flatMap((words) => [
          ...(byWord.get(words[0]!) ?? []),
          ...words.flatMap((word) => [...(byFirst.get(word) ?? [])]),
        ]),
    );
    for (const other of beside) {
      if (other !== at && sharesMove(one, moving[other]!)) {
        const pair: [number, number] = at < other ? [at, other] : [other, at];
        pairs.set(pair.join(' '), pair);
      }
    }
  }
  return [...pairs.values()];
}
