/**
 * A read ICU pattern as JavaScript's regular expression for one text. With the flag `w`, each
 * `\b` and `\B` gets its test for that text, and a pattern that starts at `\G` finds each match
 * where the last one ended, as ICU does. No match starts between the two halves of a character.
 */
import type { IcuPattern } from './icu-pattern-types.ts';
import type { Source } from './icu-tokens.ts';
import { UnreadablePattern } from './icu-cursor.ts';
import { NOT_IN_CR_LF, WHOLE_CHARACTER } from './icu-escapes.ts';
import { wordBoundaryTest } from './word-boundaries.ts';

/** Whether a pattern's regular expression depends on the text that it searches. */
export const dependsOnText = ({ source, limits }: IcuPattern): boolean =>
  limits.length > 0 || source.some((part) => typeof part !== 'string');

/**
 * A pattern as a regular expression that finds each of its matches in one text.
 *
 * @param pattern - The pattern, as `readIcuPattern` gives it.
 * @param text - The text it searches, whose word boundaries `\b` and `\B` find with the flag `w`.
 * @returns A global regular expression, for that text.
 * @throws UnreadablePattern, where the pattern finds word boundaries that the text does not tell
 *   apart, or where the text is one of the pattern's limits.
 */
export function patternRegExp(pattern: IcuPattern, text: string): RegExp {
  const limit = pattern.limits.find((each) => each.text.test(text));
  if (limit) {
    throw new UnreadablePattern(limit.part);
  }
  const start = `${WHOLE_CHARACTER}${pattern.startsLine ? NOT_IN_CR_LF : ''}`;
  const source = `${start}(?:${sourceFor(pattern.source, text)})`;
  // The sticky flag `y` starts each match where the last one ended.
  const flags = `g${pattern.fromLastMatch ? 'y' : ''}${pattern.flags}`;
  return pattern.fromLastMatch ? new FromLastMatch(source, flags) : new RegExp(source, flags);
}

/** A pattern's source as text, with each word boundary test made for one text. */
function sourceFor(source: Source, text: string): string {
  let words: string | undefined;
  let made = '';
  for (const part of source) {
    if (typeof part === 'string') {
      made += part;
    } else {
      words ??= wordBoundaryTest(text);
      made += part.wordBoundary ? words : `(?!${words})`;
    }
  }
  return made;
}

/**
 * The matches of a pattern that starts at `\G`, the end of the last match. Each match starts where
 * the last one ended. After an empty match, ICU looks on from the next character, where no match
 * ended, so it finds no more. A search from the start of a text, at `lastIndex` 0, starts anew.
 */
class FromLastMatch extends RegExp {
  #ended = false;

  override exec(text: string): RegExpExecArray | null {
    if (this.lastIndex === 0) {
      this.#ended = false;
    }
    if (this.#ended) {
      // As a global search that finds no more, it starts from the start of the next text.
      this.lastIndex = 0;
      return null;
    }
    const match = super.exec(text);
    this.#ended = match?.[0] === '';
    return match;
  }
}
