/**
 * The spelling of a placeholder's name. Scrivener reads a name in any capitals, as its Help shows with
 * `<$PARENTPOSITION>`, `<$N:…>` and `<$Img:…>`. In a few names the capitals mean something.
 */

import type { Value } from './placeholder-value.ts';

/** The names where the capitals choose the form of the number, such as `R` for `IV` and `r` for `iv`. */
const EXACT = new Set(['R', 'L', 'W', 'AHN']);

/** The names that the library spells with capitals, by the name in small letters. */
const SPELLED = new Map(
  [
    'BLANK_PAGE',
    'linkID',
    'subDocCount',
    'descendantCount',
    'docTarget',
    'draftTarget',
    'sessionTarget',
    'pageGroupTitle',
    'pageGroupParentTitle',
  ].map((name) => [name.toLowerCase(), name]),
);

/** What starts the name of a placeholder that restarts a stream. Its keyword follows, as written. */
export const RESET_PREFIX = 'rst_';

/**
 * The name of a placeholder in the spelling that the library reads.
 *
 * @param written - The name, as the text writes it.
 * @returns The name: as written where its capitals choose the form of a number, or are a keyword's.
 */
export function spelled(written: string): string {
  if (EXACT.has(written)) {
    return written;
  }
  const lower = written.toLowerCase();
  if (lower.startsWith(RESET_PREFIX)) {
    return `${RESET_PREFIX}${written.slice(RESET_PREFIX.length)}`;
  }
  return SPELLED.get(lower) ?? lower;
}

/**
 * A value by the capitals of the name that a text writes: in capitals for a name in capitals, such as
 * `<$TITLE>`, unless those capitals choose the form of a number.
 */
export function cased(written: string, value: Value): Value {
  const isCapitals = written !== spelled(written) && written === written.toUpperCase();
  return isCapitals && typeof value === 'string' ? value.toUpperCase() : value;
}
