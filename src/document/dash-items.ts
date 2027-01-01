/** The items of lists that a style marks with a dash, where Markdown reads that dash as another mark. */
import type { Edit } from '../rtf/bound-edits.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { ruleEscaped } from '../rtf/markdown-escapes.ts';
import type { MarkdownStyle } from './markdown-style.ts';

/** The mark of an item with a dash, and the item's text on its first line. */
const DASH_LINE = /^(?<mark>(?<indent> *)-(?: |$))(?<words>.*)/;

/** A line with no words: an empty one, or the mark of an item alone. */
const NO_WORDS = /^\s*(?:[-+*]|\d+[.)])?\s*$/;

/** How far a line goes in. */
const indentOf = (line: string) => line.length - line.trimStart().length;

/** Whether a dash with no words would underline the text of the line above it, as a heading. */
const underlines = (indent: string, above: string) =>
  !NO_WORDS.test(above) && (above.startsWith('\t') || indentOf(above) < indent.length);

/** The change that keeps an item an item, from its start in the text. */
function itemEdit(text: string, start: number): Edit[] {
  const [first] = text.slice(start).split('\n', 1);
  const { mark, indent, words } = DASH_LINE.exec(first!)?.groups ?? {};
  if (mark === undefined) {
    return [];
  }
  if (words!.trim() === '') {
    const [, above = ''] = text.slice(0, start).split('\n').toReversed();
    return underlines(indent!, above) ? [{ start, end: start, text: '\n' }] : [];
  }
  const escape = ruleEscaped(words!, mark);
  const from = start + mark.length;
  return escape ? [{ start: from + escape.start, end: from + escape.end, text: escape.text }] : [];
}

/**
 * A finished compile whose items with a dash read as items. An escape comes before dashes that would
 * make a dividing line with the item's own. An empty line comes before an inner item with no words
 * that would make a heading of the item above it.
 */
export const keptDashItems = (text: BoundText, { listMark }: MarkdownStyle = {}): BoundText =>
  listMark === '-'
    ? text.edit(
        text.marks
          .filter(ofKind('list'))
          .toSorted((a, b) => a.start - b.start)
          .flatMap(({ start }) => itemEdit(text.text, start)),
      )
    : text;
