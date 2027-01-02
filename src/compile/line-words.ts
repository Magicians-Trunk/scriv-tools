/** The words of the lines of a compile and of its file, and how alike two lines are by them. */
import { withoutNumbers } from './placed-lines.ts';
import type { FileLine, PlacedLine } from './placed-lines.ts';

/** A word, without the marks of Markdown. */
const WORD = /[\p{L}\p{N}]+/gu;

/** The words of a line, in small letters. */
const wordsOf = (line: string): string[] => line.toLowerCase().match(WORD) ?? [];

/** The first word of a line or its last one, without the marks around it. A mark alone is a word too. */
export function edgeWord(line: string, isFirst: boolean): string {
  const word = line.split(' ').at(isFirst ? 0 : -1)!;
  return wordsOf(word).join('') || word;
}

/** How much of the words of two lines is the same, from 0 to 1. */
export function likeness(one: string, other: string): number {
  const [words, others] = [wordsOf(one), wordsOf(other)];
  const left = new Set(others);
  const shared = words.filter((word) => left.delete(word)).length;
  return shared === 0 ? 0 : (2 * shared) / (words.length + others.length);
}

/** The words of a line by their numbers, each once, and how many the line has. */
export interface LineWords {
  numbers: readonly number[];
  count: number;
  /** What the layout writes before the text in a line of the compile, or a line of the file, with no numbers. */
  alike: string;
}

/** The words of the lines of both texts in a part, each line split once. */
interface TextsWords {
  was: readonly LineWords[];
  now: readonly LineWords[];
  /** How many words there are. */
  size: number;
}

/** The words of some lines of both texts, where each word has the same number in all of them. */
export function wordsIn(was: readonly PlacedLine[], now: readonly FileLine[]): TextsWords {
  const numbers = new Map<string, number>();
  const numberOf = (word: string) => {
    const number = numbers.get(word) ?? numbers.size;
    numbers.set(word, number);
    return number;
  };
  const read = (words: string, alike: string): LineWords => {
    const all = wordsOf(words).map(numberOf);
    return { numbers: [...new Set(all)], count: all.length, alike: withoutNumbers(alike) };
  };
  const old = was.map(({ words, before }) => read(words, before));
  const next = now.map(({ words }) => read(words, words));
  return { was: old, now: next, size: numbers.size };
}
