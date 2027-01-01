/**
 * The words that a change takes out of its place and puts there, and whether those of two changes
 * are one move. A sentence or a phrase that stands whole at the other place moved. One that shares
 * a run of words, most of its words, or a word that stands nowhere else, may have moved with an
 * edit, and the person says whether it did.
 */
import type { UncompiledChange } from './change-set.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { mayBeOne } from './moved-paragraphs.ts';
import type { PlainTexts, WordsMoving } from './stray-words.ts';
import { textHunks, wordLists } from './word-merge.ts';

/** A sentence, or a part of one, that a change takes out or puts in. */
export interface Phrase {
  /** The phrase as the text has it. */
  text: string;
  /** Its words in order, each with a space on both sides, so that a search finds whole words. */
  run: string;
  /** Whether it is a part of a sentence whose other words stay. */
  isCut: boolean;
}

/** What a change takes out of its place, and what it puts there. */
export interface Moving extends WordsMoving {
  went: Phrase[];
  came: Phrase[];
}

/** Between two sentences, or two lines. */
const SENTENCE_END = /\n+|(?<=[.!?])\s+/;
const SENTENCE_ENDS = new RegExp(SENTENCE_END, 'g');

const NUMBERS = /^[\s\p{N}]+$/u;

/** The words of a run. */
const wordsIn = ({ run }: Phrase) => run.trim().split(' ');

/** A phrase in lower case, since the first word of a sentence can move to the middle of one. */
const lowerCased = (phrase: Phrase): Phrase => ({ ...phrase, run: phrase.run.toLowerCase() });

/** The words of a text, in order. */
const wordsOfText = (text: string): string[] => wordLists([text]).flat();

/** Some words as a phrase, or none where the text holds no word. */
function phraseOf(text: string, isCut: boolean): Phrase[] {
  const words = wordsOfText(text);
  return words.length === 0 ? [] : [{ text: text.trim(), run: ` ${words.join(' ')} `, isCut }];
}

/** The sentences of a text that hold words. */
export const phrasesOf = (text: string): Phrase[] =>
  text.split(SENTENCE_END).flatMap((sentence) => phraseOf(sentence, false));

/** The place of each sentence of a text. */
function sentencesIn(text: string): BlockPlace[] {
  const ends = [...text.matchAll(SENTENCE_ENDS)];
  const starts = ends.map((end) => end.index + end[0].length);
  return [0, ...starts].map((start, at) => ({ start, end: ends[at]?.index ?? text.length }));
}

/** The part of a sentence that stands at a changed place. */
interface Piece extends BlockPlace {
  sentence: BlockPlace;
  /** Whether it is in a heading. */
  isHeading: boolean;
}

/** The parts of the sentences of a text that stand at some places. */
function piecesAt(text: string, places: readonly BlockPlace[]): Piece[] {
  const sentences = sentencesIn(text);
  return places.flatMap((place) =>
    sentences
      .filter(({ start, end }) => start < place.end && place.start < end)
      .map((sentence) => ({
        start: Math.max(sentence.start, place.start),
        end: Math.min(sentence.end, place.end),
        sentence,
        isHeading: text[text.lastIndexOf('\n', sentence.start - 1) + 1] === '#',
      })),
  );
}

/**
 * The phrases of a text that stand at some places. The number of a heading comes from the layout, so a
 * number alone in a heading is no word that moves.
 */
const phrasesAt = (text: string, places: readonly BlockPlace[]): Phrase[] =>
  piecesAt(text, places).flatMap(({ start, end, sentence, isHeading }) => {
    const piece = text.slice(start, end);
    const whole = wordsOfText(text.slice(sentence.start, sentence.end));
    return phraseOf(piece, wordsOfText(piece).length < whole.length).filter(
      ({ run }) => !isHeading || !NUMBERS.test(run),
    );
  });

/**
 * The words of a text that stand at some places, but for the numbers of a heading and what `plain`
 * leaves out. A plain text is as long as its own, so each piece stands at the same place in both.
 */
const wordsAt = (text: string, places: readonly BlockPlace[], plain: string): string[] =>
  piecesAt(text, places).flatMap(({ start, end, isHeading }) =>
    wordsOfText(plain.slice(start, end)).filter((word) => !isHeading || !NUMBERS.test(word)),
  );

/** The places of what a change from one text to another takes out, and of what it puts in. */
function changedPlaces(from: string, to: string): Record<'went' | 'came', BlockPlace[]> {
  const hunks = textHunks(from, to);
  return {
    went: hunks,
    came: hunks.map(({ nowStart, nowEnd }) => ({ start: nowStart, end: nowEnd })),
  };
}

/** Some places of a text, with those joined that no word stays between. */
function withNoGaps(text: string, places: readonly BlockPlace[]): BlockPlace[] {
  const joined: BlockPlace[] = [];
  for (const { start, end } of places) {
    const last = joined.at(-1);
    if (last !== undefined && wordsOfText(text.slice(last.end, start)).length === 0) {
      last.end = end;
    } else {
      joined.push({ start, end });
    }
  }
  return joined;
}

/**
 * The phrases that a change from one text to another takes out, and those that it puts in. Changed
 * words with only spaces between them are one phrase, as where another paragraph stands there now.
 */
export function phrasesBetween(from: string, to: string): Record<'went' | 'came', Phrase[]> {
  const { went, came } = changedPlaces(from, to);
  return {
    went: phrasesAt(from, withNoGaps(from, went)),
    came: phrasesAt(to, withNoGaps(to, came)),
  };
}

/** What a change takes out and puts in, between two texts. */
export function movingOf(
  { was, now }: Pick<UncompiledChange, 'was' | 'now'>,
  before: string,
  after: string,
  plain: PlainTexts,
): Moving {
  const old = (text: string) => (was === undefined ? '' : text.slice(was.start, was.end));
  const next = (text: string) => (now === undefined ? '' : text.slice(now.start, now.end));
  const [from, to] = [old(before), next(after)];
  const { went, came } = changedPlaces(from, to);
  return {
    wentWords: wordsAt(from, went, old(plain.of(before))),
    cameWords: wordsAt(to, came, next(plain.of(after))),
    went: phrasesAt(from, went),
    came: phrasesAt(to, came),
  };
}

/** How many words in a row two texts share that may be one. */
const RUN = 3;

/** The runs of words of a phrase. */
function runsOf(phrase: Phrase): Set<string> {
  const words = wordsIn(phrase);
  return new Set(words.slice(RUN - 1).map((_, at) => words.slice(at, at + RUN).join(' ')));
}

/** Two phrases, one that went and one that came, that are or may be one that moved. */
export interface PhrasePair {
  was: string;
  now: string;
  /** Whether one holds the other whole, with words enough that this is no chance. */
  isSure: boolean;
}

/**
 * Whether one of two phrases holds the other. One with too few words for a run says nothing in the
 * middle of a sentence, where a common word stands by chance. Two such sentences are one where they
 * read the same.
 */
function holdsOther(one: Phrase, other: Phrase, isShort: boolean): boolean {
  return isShort
    ? one.run === other.run && !one.isCut && !other.isCut
    : one.run.includes(other.run) || other.run.includes(one.run);
}

/**
 * The pairs of phrases of two places that are one that moved, or that may be.
 *
 * @param went - The phrases that one place loses.
 * @param came - The phrases that the other place gets.
 * @param stray - The words that the project would lose, or hold twice, with one of the two places
 *   alone. Two phrases that share one of them may be one.
 */
export function movesBetween(
  went: readonly Phrase[],
  came: readonly Phrase[],
  stray: ReadonlySet<string>,
): PhrasePair[] {
  const old = went.map((phrase) => ({ phrase, runs: runsOf(phrase) }));
  return came.flatMap((to) => {
    const has = runsOf(to);
    const strays = wordsIn(lowerCased(to)).filter((word) => stray.has(word));
    return old.flatMap(({ phrase: from, runs }) => {
      const isShort = runs.size === 0 || has.size === 0;
      const isWhole = holdsOther(from, to, isShort);
      const isLike =
        [...runs].some((run) => has.has(run)) ||
        strays.some((word) => lowerCased(from).run.includes(` ${word} `)) ||
        mayBeOne(from.run, to.run);
      return isWhole || isLike
        ? [{ was: from.text, now: to.text, isSure: isWhole && !isShort }]
        : [];
    });
  });
}
