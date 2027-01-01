/** The keys that the blocks of two versions of a compiled file match on, by which a filled separator is no text. */
import type { BlockPlace } from './compiled-changes.ts';

/** What marks the key of a filled separator, which no text of a file holds. */
const SEPARATOR_KEY = '\0';

/**
 * What each block must match on to read the same: its text, and whether it is a separator that the
 * compile filled in, since text of a person can read as one.
 */
export const keysOf = (
  blocks: readonly BlockPlace[],
  texts: readonly string[],
  filled: ReadonlySet<number>,
): string[] =>
  texts.map((text, at) => (filled.has(blocks[at]!.start) ? `${SEPARATOR_KEY}${text}` : text));

/**
 * Whether two blocks, by their keys, are one separator that the compile filled in. A person renamed it
 * with the title after it, and the compile writes it from the title.
 */
export const isFilled = (was: string, now: string) =>
  was.startsWith(SEPARATOR_KEY) && now.startsWith(SEPARATOR_KEY);
