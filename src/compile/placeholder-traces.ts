/**
 * The words that trace a placeholder in printed text: its words, with a word beside them as the
 * compile printed them.
 */
import type { TextEdit } from './text-steps-back.ts';

/** The words of a text, in order. */
export const wordsOf = (text: string): string[] => text.split(/\s+/).filter((word) => word !== '');

/** Whether some words hold others as a run, one after another. */
export const holdsRun = (words: readonly string[], run: readonly string[]): boolean =>
  words.some((_word, at) => run.every((word, step) => words[at + step] === word));

/**
 * The runs of words of a printed reading that hold the words of each placeholder at `kept`
 * together with a word beside them: one with the word before them, and one with the word after.
 */
export function tracesOf(reading: string, kept: readonly TextEdit[]): string[][] {
  const spans = [...reading.matchAll(/\S+/g)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
    word: match[0],
  }));
  return kept.flatMap(({ start, end }) => {
    const first = spans.findIndex((span) => span.end > start);
    const last = spans.findLastIndex((span) => span.start < end);
    const run = (from: number, to: number) => spans.slice(from, to + 1).map(({ word }) => word);
    return [
      ...(first > 0 ? [run(first - 1, last)] : []),
      ...(last < spans.length - 1 ? [run(first, last + 1)] : []),
    ];
  });
}
