/**
 * The case that a layout gives a title's prefix and suffix, as marks over each character that it
 * changes, so that a link can have the text as it was before that case.
 */
import type { Cased } from './bound-marks.ts';

/**
 * How many characters each character of a text has in its case, such as two for the `ß` of `STRASSE`.
 * None where the case of the text is not that of its characters one by one.
 */
function lengthsIn(text: string, was: string): number[] | undefined {
  const lengths: number[] = [];
  let at = 0;
  for (const char of was) {
    const cased = [char, char.toUpperCase(), char.toLowerCase()].find((each) =>
      text.startsWith(each, at),
    );
    if (cased === undefined) {
      return undefined;
    }
    lengths.push(cased.length);
    at += cased.length;
  }
  return at === text.length ? lengths : undefined;
}

/**
 * The marks of a text in a case: one for each character that the case changes. Where the characters
 * do not line up, one mark holds all of the text.
 *
 * @param text - The text in the case.
 * @param was - The text before the case.
 * @param at - Where the text starts in what the marks are on.
 */
export function casedMarks(text: string, was: string, at = 0): Cased[] {
  const lengths = lengthsIn(text, was);
  if (lengths === undefined) {
    return [{ kind: 'cased', start: at, end: at + text.length, was }];
  }
  let start = at;
  return Array.from(was).flatMap((char, index): Cased[] => {
    const end = start + lengths[index]!;
    const mark: Cased = { kind: 'cased', start, end, was: char };
    start = end;
    return text.slice(mark.start - at, end - at) === char ? [] : [mark];
  });
}
