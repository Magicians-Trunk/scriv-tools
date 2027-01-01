/**
 * The words of a text, as a second ingest compares them: letters and numbers side by side, with each
 * placeholder one word, which ends a word that it touches.
 */
import { placeholdersIn } from './filled-text.ts';

/** A word: letters and numbers side by side. */
const WORD = /[\p{L}\p{N}]+/gu;

/** A word or a placeholder, which nothing cuts, and its place. */
export interface Word {
  word: string;
  start: number;
  end: number;
}

/** Each word and placeholder of a text, with its place, in order. */
export function wordPlaces(text: string): Word[] {
  const placeholders = placeholdersIn(text).map(({ text: word, start, end }) => ({
    word,
    start,
    end,
  }));
  const words = Array.from(text.matchAll(WORD), ({ 0: word, index }) => ({
    word,
    start: index,
    end: index + word.length,
  })).filter(({ start }) => !placeholders.some((each) => each.start <= start && start < each.end));
  return [...words, ...placeholders].toSorted((one, other) => one.start - other.start);
}
