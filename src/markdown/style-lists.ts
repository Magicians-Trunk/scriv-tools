/**
 * Whether the marks of a Markdown list are text that a paragraph style writes. A list is the common
 * case, so its marks are a style's only where the style writes the same bytes, and a list of the
 * project does not.
 */
import type { List, ListItem } from 'mdast';
import { itemMark } from '../document/markdown-style.ts';
import type { FileReading, FoundConstruct } from './classify-constructs.ts';
import type { Opening } from './classify-steps.ts';
import { lineOf } from './inline-constructs.ts';
import { endStyle, startStyle } from './found-styles.ts';
import { spacesStyle, writesOnce } from './style-runs.ts';

/** What a line of text holds that the compile escapes, where a list item starts with it. */
const ESCAPED = /^[[\]_*`#>|\\]/;

/** The style of a paragraph's text, and what it writes. */
const openingOf = ({ reading }: FileReading, style: string | undefined): Opening | undefined =>
  reading.openings.find((opening) => opening.style === style && opening.marker === undefined);

/** Whether a list of the project writes an item with the mark that the file has. */
function isOwnItem(read: FileReading, list: List, item: ListItem, at: number): boolean {
  const { model, escapes } = read.reading;
  const mark = `${itemMark(model.format.markdown ?? {}, list.ordered ? at + 1 : undefined)} `;
  const line = lineOf(read, item);
  const rest = line.slice(mark.length);
  return line.startsWith(mark) && /^\S/.test(rest) && !(escapes && ESCAPED.test(rest));
}

/** How many empty lines stand after each item but the last. */
const gapsOf = ({ children }: List) =>
  children
    .slice(1)
    .map(({ position }, at) => position!.start.line - children[at]!.position!.end.line - 1);

/** Whether the compile of the styles writes the empty lines between the items as the file has them. */
function keepsGaps(read: FileReading, list: List, words: readonly FoundConstruct[]): boolean {
  const { model, writing } = read.reading;
  return gapsOf(list).every((gap, at) => {
    const style = endStyle(words[at])!;
    if (gap === 0) {
      return !spacesStyle(model.format, style) && !writing.scripts;
    }
    return (
      writing.spaces &&
      (!writing.tightStyles.has(style) || words[at + 1]!.construct.continues === true)
    );
  });
}

/** Whether the compile of a style writes one paragraph of a list as the file has it. */
function keepsItem(
  read: FileReading,
  item: ListItem,
  words: FoundConstruct,
  next: FoundConstruct | undefined,
): boolean {
  const { start, end } = item.position!;
  const text = read.body.slice(start.offset, end.offset);
  const { closing, lineEnd } = openingOf(read, endStyle(words))!;
  return (
    text.endsWith(next?.construct.continues === true ? lineEnd : closing) && !/\n[ \t]/.test(text)
  );
}

/** Whether a paragraph starts a style that writes its text once again, right after a run of it. */
function joinsBefore(read: FileReading, words: FoundConstruct, before?: FoundConstruct): boolean {
  const style = startStyle(words);
  const opening = openingOf(read, style);
  return (
    before !== undefined &&
    endStyle(before) === style &&
    opening !== undefined &&
    writesOnce(opening) &&
    words.construct.continues !== true
  );
}

/**
 * What the marks of a list are: Markdown's own, or text that styles write. They are a style's where
 * each item is one paragraph with its mark in that text, and the compile of the styles writes the list
 * as the file has it. Where a list of the project writes it so too, they can be either.
 *
 * @param read - The file.
 * @param list - The list.
 * @param words - The paragraphs of the list, each in the style that its line gives it.
 */
export function marksOfList(
  read: FileReading,
  list: List,
  words: readonly FoundConstruct[],
): 'list' | 'style' | 'either' {
  const isPlain = list.children.every(
    ({ children: [first, ...others] }) => first?.type === 'paragraph' && others.length === 0,
  );
  const isStyles =
    isPlain &&
    words.every(({ construct }) => construct.textFrom !== undefined) &&
    list.children.every((item, at) => keepsItem(read, item, words[at]!, words[at + 1])) &&
    !words.some((each, at) => joinsBefore(read, each, words[at - 1])) &&
    keepsGaps(read, list, words);
  if (!isStyles) {
    return 'list';
  }
  return list.children.every((item, at) => isOwnItem(read, list, item, at)) ? 'either' : 'style';
}
