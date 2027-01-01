/** Whether one replacement row changes the text that another row writes. */
import { wholeWordSource } from '../project/search-query.ts';
import { literalPattern } from './literal-pattern.ts';
import { WILDCARD } from './replacements.ts';
import type { Replacement } from './replacements.ts';

/** Whether the end of `head` is the start of `tail`, by at least one character. */
function overlaps(head: string, tail: string): boolean {
  for (let size = Math.min(head.length, tail.length); size > 0; size -= 1) {
    if (head.endsWith(tail.slice(0, size))) {
      return true;
    }
  }
  return false;
}

/**
 * Whether a later row finds text that this row writes, so that the later row changes it before
 * the compile writes it: the later row's text lies in this row's, holds it, or runs into it at
 * either end. Only a later row of plain text tells: a regular expression's match its settings do
 * not give. A later row with Whole Word finds the text only where it can stand as whole words.
 *
 * @param row - The replacement row.
 * @param later - A row that runs after it.
 * @returns Whether `later` finds text in what `row` writes.
 */
export function feeds(row: Replacement, later: Replacement): boolean {
  if (later.ignore || later.regex || later.replace.includes(WILDCARD) || later.replace === '') {
    return false;
  }
  const fold = (text: string) => (later.caseSensitive ? text : text.toLowerCase());
  const wrote = fold(row.with);
  const found = fold(later.replace);
  if (found.includes(wrote)) {
    return true;
  }
  if (later.wholeWord) {
    return feedsWholeWords(row.with, later);
  }
  return wrote.includes(found) || overlaps(wrote, found) || overlaps(found, wrote);
}

/**
 * Whether a later row with Whole Word finds its text in what a row writes, in it or run into it
 * at either end. The text beyond what the row writes is not known, so it can bound a match.
 */
function feedsWholeWords(wrote: string, later: Replacement): boolean {
  const found = Array.from(later.replace);
  const ignoresCase = !later.caseSensitive;
  if (wholeIn(wrote, found, ignoresCase, (source) => source)) {
    return true;
  }
  for (let size = 1; size < found.length; size += 1) {
    if (
      wholeIn(wrote, found.slice(0, size), ignoresCase, (source) => `${source}$`) ||
      wholeIn(wrote, found.slice(-size), ignoresCase, (source) => `^${source}`)
    ) {
      return true;
    }
  }
  return false;
}

/** Whether a piece of a row's text matches as whole words in a text, at the place `anchored` sets. */
function wholeIn(
  text: string,
  piece: string[],
  ignoresCase: boolean,
  anchored: (source: string) => string,
): boolean {
  const { source, flags } = literalPattern(piece.join(''), ignoresCase);
  return new RegExp(anchored(wholeWordSource(source)), flags).test(text);
}
