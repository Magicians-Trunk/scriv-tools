/** The words that went from the lines of a compiled file, which say where a line that came is from. */
import type { AlignedFile } from './file-sections.ts';

/** A word, without the marks of Markdown. */
const WORD = /[\p{L}\p{N}]+/gu;

/** The words of a line, in small letters. */
const wordsOf = (line: string): string[] => line.toLowerCase().match(WORD) ?? [];

/** Each two words side by side in a line, or the word of a line with one. */
const pairsOf = (words: readonly string[]): string[] =>
  words.length === 1 ? [...words] : words.slice(1).map((word, at) => `${words[at]} ${word}`);

/** The words that went, one by one and in pairs, by the number of the section that they went from. */
export type GoneWords = ReadonlyMap<number, ReadonlySet<string>>;

/** The words that each section of a compile has no more in the lines where it had them. */
export function goneWords({ was, now, steps }: AlignedFile): GoneWords {
  const gone = new Map<number, Set<string>>();
  for (const step of steps) {
    if (step.kind !== 'gone' && step.kind !== 'changed') {
      continue;
    }
    const { section, words, isBreak } = was[step.was]!;
    if (isBreak) {
      continue;
    }
    const old = wordsOf(words);
    const has = step.kind === 'changed' ? wordsOf(now[step.now]!.words) : [];
    const stays = new Set([...has, ...pairsOf(has)]);
    const own = gone.get(section) ?? new Set();
    [...old, ...pairsOf(old)].filter((each) => !stays.has(each)).forEach((each) => own.add(each));
    gone.set(section, own);
  }
  return gone;
}

/** Whether most of the words of a line stood side by side in the same order among words that went. */
export function isFrom(line: string, gone: ReadonlySet<string> | undefined): boolean {
  const pairs = pairsOf(wordsOf(line));
  return gone !== undefined && 2 * pairs.filter((each) => gone.has(each)).length > pairs.length;
}
