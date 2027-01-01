/** The text of a section's heading, from the marks of its parts. */
import type { HeadingPart } from './bound-marks.ts';
import type { BoundText } from './bound-text.ts';
import { uncasedText } from './look-markers.ts';

/** The text of each part of a heading. */
export type HeadingParts = Partial<Record<HeadingPart['part'], string>>;

/** A section's heading in the compiled text. */
export interface Heading {
  /** The text of each of its parts. */
  parts: HeadingParts;
  /** The text of each of its parts, before the case that the layout gives its prefix and suffix. */
  uncased: HeadingParts;
  /**
   * Its first line, without the spaces at its ends: the name links give it. A prefix before the
   * hashes is not in it.
   */
  firstLine: string;
  /** Where in the compiled text its first line ends, before the spaces there. */
  firstLineEnd: number;
}

/**
 * A heading's first line, without the spaces at its ends, and how far into `text` it ends: a
 * Markdown heading is one line, and what is on it names the heading.
 */
function firstLine(text: string): { line: string; end: number } {
  const [first = ''] = text.split('\n');
  return { line: first.trim(), end: first.trimEnd().length };
}

/**
 * The heading that the marks of its parts mark.
 *
 * @param bound - The text.
 * @param marks - The marks of the heading's parts.
 */
export function headingFrom(bound: BoundText, marks: readonly HeadingPart[]): Heading {
  const parts: HeadingParts = {};
  const uncased: HeadingParts = {};
  for (const mark of marks) {
    parts[mark.part] = bound.text.slice(mark.start, mark.end);
    uncased[mark.part] = uncasedText(bound, mark.start, mark.end);
  }
  const line = marks.filter(({ outside }) => !outside);
  const { title = '', suffix = '' } = parts;
  const prefix = line.length === marks.length ? (parts.prefix ?? '') : '';
  const start = Math.min(...line.map((mark) => mark.start));
  const end = Math.max(...marks.map((mark) => mark.end));
  return {
    parts,
    uncased,
    firstLine: firstLine(`${prefix}${title}${suffix}`).line,
    firstLineEnd: start + firstLine(bound.text.slice(start, end)).end,
  };
}
