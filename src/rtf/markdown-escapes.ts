/**
 * The escapes that the conversion of rich text writes, so that typed text reads as typed in
 * Markdown. The compile writes them, and the reads of its text take them back.
 */

/** The marks that take a backslash, wherever they are in the text. */
const MARKS = String.raw`[\\${'`'}*_{}[\]<>|^~#]`;

/** What stands for an ampersand, which can start a character reference. */
const AMPERSAND = '&amp;';

/** A star between two spaces, which starts and ends no emphasis, so it takes no backslash. */
const LONE_STAR = String.raw`(?<=[^\S\n])\*(?=[^\S\n])`;

/** An escape of such a star, which the compile never writes. */
const LONE_STAR_ESCAPE = String.raw`(?<=[^\S\n])\\\*(?=[^\S\n])`;

/** Each character that is escaped wherever it is in the text. */
const ESCAPED_ANYWHERE = new RegExp(`(?!${LONE_STAR})${MARKS}|&`, 'g');

/**
 * The marks of typed text that the conversion of rich text escapes: all of Markdown's, or those of bold
 * and italics alone. Scrivener 3.5.2 escapes a star and an underscore, and no other mark, where it does
 * not escape special characters.
 */
export type EscapedMarks = 'all' | 'emphasis';

/** Each mark of bold and italics that is escaped, wherever it is in the text. */
const EMPHASIS_ANYWHERE = new RegExp(`(?!${LONE_STAR})[*_]`, 'g');

/** Each escape in a text, with its mark where that is one of bold and italics. */
const EMPHASIS_ESCAPE = /\\(?:([*_])|[^])/g;

/** Each escape of a character that is escaped wherever it is. */
const ESCAPE_ANYWHERE = new RegExp(String.raw`\\(${MARKS})|${AMPERSAND}`, 'g');

/** Each escape that the compile writes for a character that is escaped wherever it is. */
const COMPILE_ESCAPE = new RegExp(`(?!${LONE_STAR_ESCAPE})(?:${ESCAPE_ANYWHERE.source})`, 'g');

/** A bullet, or a number of a list, where it starts a line. A rule of dashes takes no escape. */
const LINE_MARK = /^(?<before>\s*)(?:(?<number>\d+)[.)](?=\s|$)|[-+](?=\s|$))/;

/** A line's start in Markdown where a list can start: only the marks of quotes and lists. */
const BLOCK_START = /^[\s>]*(?:(?:[-+*]|\d+[.)])\s+)*$/;

/** A character with its escape. */
const escapeOf = (character: string): string => (character === '&' ? AMPERSAND : `\\${character}`);

/** An escape's place in a text, and what is written there. */
export interface Escape {
  /** The offset of the character that is escaped. */
  start: number;
  /** The offset just past it. */
  end: number;
  /** The character with its escape. */
  text: string;
}

/** The escapes of the marks that take one wherever they are in a text. */
export const marksEscaped = (text: string, marks: EscapedMarks = 'all'): Escape[] =>
  Array.from(
    text.matchAll(marks === 'all' ? ESCAPED_ANYWHERE : EMPHASIS_ANYWHERE),
    ({ 0: character, index }) => ({
      start: index,
      end: index + 1,
      text: escapeOf(character),
    }),
  );

/** Text with each mark escaped that takes an escape wherever it is. */
export const escapeMarks = (text: string, marks: EscapedMarks = 'all'): string =>
  text.replaceAll(marks === 'all' ? ESCAPED_ANYWHERE : EMPHASIS_ANYWHERE, escapeOf);

/** Text without the escapes of the marks of bold and italics. Each other escape stays. */
export const unescapeEmphasis = (text: string): string =>
  text.replaceAll(EMPHASIS_ESCAPE, (escape, mark: string | undefined) => mark ?? escape);

/** Whether Markdown has the escapes of bold and italics that the compile writes for its text. */
export const isEmphasisEscaped = (markdown: string): boolean =>
  escapeMarks(unescapeEmphasis(markdown), 'emphasis') === markdown;

/**
 * The escape of the mark that would make a line a list item or a rule.
 *
 * @param line - The line, from the start of its text to its end.
 * @param before - What Markdown has on the line before that text, such as `> ` or `* `.
 * @returns The escape, by its place in `line`. None where the line starts neither.
 */
export function lineStartEscaped(line: string, before = ''): Escape | undefined {
  const mark = BLOCK_START.test(before) ? LINE_MARK.exec(line)?.groups : undefined;
  if (mark === undefined) {
    return undefined;
  }
  const start = mark.before!.length + (mark.number?.length ?? 0);
  return { start, end: start + 1, text: escapeOf(line[start]!) };
}

/** What stands before the text of an item whose mark is a dash. */
const DASH_ITEM = /^\s*-\s+$/;

/** Text of dashes and spaces alone, which makes a rule with one dash more. */
const DASHES = /^(?<before>\s*)-\s*-[-\s]*$/;

/**
 * The escape of the first dash of an item's text that would make a dividing line with the item's own
 * dash, as in `- --`.
 *
 * @param line - The item's text, to the end of its line.
 * @param before - What Markdown has on the line before that text.
 * @returns The escape, by its place in `line`. None where the two make no dividing line.
 */
export function ruleEscaped(line: string, before: string): Escape | undefined {
  const dashes = DASH_ITEM.test(before) ? DASHES.exec(line)?.groups : undefined;
  if (dashes === undefined) {
    return undefined;
  }
  const start = dashes.before!.length;
  return { start, end: start + 1, text: escapeOf('-') };
}

/** Text without the escapes that the compile writes wherever they are. */
export const unescapeMarks = (text: string): string =>
  text.replaceAll(ESCAPE_ANYWHERE, (_, mark: string | undefined) => mark ?? '&');

/**
 * The Markdown of a text with each escape taken out that the compile writes for that text, its
 * character too. An escape that is left is one that the compile does not write.
 *
 * @param markdown - The Markdown.
 * @param before - What stands on its line before it.
 * @returns What is left of the Markdown.
 */
export function withoutCompileEscapes(markdown: string, before: string): string {
  const [start, number, mark] = /^(\s*\d*)\\([-+.)])/.exec(markdown) ?? [];
  const line = start === undefined ? markdown : `${number}${mark}${markdown.slice(start.length)}`;
  const isWritten = lineStartEscaped(line, before) ?? ruleEscaped(line, before);
  const kept = start !== undefined && isWritten ? line : markdown;
  return kept.replaceAll(COMPILE_ESCAPE, '');
}
