/** The words of texts, counted to compare what a file changed with what the project would change. */
import { wordPlaces } from '../markdown/text-words.ts';

/** How many times a text holds each word, or how many more times than another does. */
export type WordCounts = Map<string, number>;

/** Counts the words of a text, `by` each. */
export function count(counts: WordCounts, text: string, by: 1 | -1): void {
  for (const { word } of wordPlaces(text)) {
    counts.set(word, (counts.get(word) ?? 0) + by);
  }
}

/** The words that the project would change otherwise than the file does. */
export const otherwise = (project: WordCounts, file: WordCounts): string[] =>
  [...project].flatMap(([word, by]) => {
    const own = file.get(word) ?? 0;
    const isOwn = by === 0 || (by < 0 ? own < 0 && by >= own : own > 0 && by <= own);
    return isOwn ? [] : [word];
  });
