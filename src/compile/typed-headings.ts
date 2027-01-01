/** The headings that are typed in the text of items, for the items that write no title. */
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { unescapeMarks } from '../rtf/markdown-escapes.ts';
import { openingHeadings } from './heading-anchors.ts';
import type { NamedHeading } from './named-headings.ts';

/** A heading whose hashes the conversion of rich text escaped: the hashes and a space, then its text. */
const ESCAPED = /^((?:\\#){1,6}[ \t]+)(\S.*)/;

/** A line that can be a typed heading, escaped or not. */
const HEADING_LINE = /^[ \t]*\\?#/m;

/** Whether a text can hold a typed heading. A read of its Markdown takes long, and this does not. */
export const mayHoldHeading = ({ text }: BoundText): boolean => HEADING_LINE.test(text);

/**
 * The first heading that is typed in the text of each item with no heading of its own, by its binder
 * ID. A link to the item goes to that heading. Scrivener 3.5.2 finds the heading in the text as it
 * was typed, so one with escaped hashes counts too.
 *
 * @param text - The text, with its marks.
 * @param read - The headings that Markdown reads in the text.
 * @param escapes - The binder IDs of the items whose text the conversion of rich text escaped.
 */
export function typedHeadings(
  text: BoundText,
  read: readonly NamedHeading[],
  escapes: ReadonlySet<string>,
): Map<string, NamedHeading> {
  const found = openingHeadings(text, read);
  if (escapes.size === 0) {
    return found;
  }
  const titled = text.headings();
  const sources = text.marks.filter(ofKind('source')).toSorted((a, b) => a.start - b.start);
  for (const { item, start, end } of sources) {
    const isOpen = escapes.has(item) && !titled.has(item) && !found.has(item);
    const line = isOpen ? ESCAPED.exec(text.text.slice(start, end)) : null;
    if (line) {
      const lineEnd = start + line[0].length;
      const typed = unescapeMarks(line[2]!);
      found.set(item, {
        start,
        end: lineEnd,
        text: typed,
        written: typed,
        writtenEnd: lineEnd,
        isEscaped: true,
      });
    }
  }
  return found;
}
