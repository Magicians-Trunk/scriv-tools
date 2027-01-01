/**
 * The item that opens a compiled file: its heading, or its text, is the first thing there that a
 * reader sees. The top of the file and the start of that item are one place, so the file's path alone
 * leads to the item.
 */
import type { Nodes } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { frontMatter } from '../markdown/front-matter.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { MarkdownHeading } from './heading-anchors.ts';

/** HTML comments, which a page does not show. */
const COMMENTS = /<!--.*?-->/gs;

/** Whether a node of a file shows nothing on its page: a comment, or the definition of a link. */
const isUnseen = (node: Nodes): boolean =>
  node.type === 'definition' ||
  (node.type === 'html' && node.value.replaceAll(COMMENTS, '').trim() === '');

/**
 * The item whose heading opens a file, or none where the file shows something before the first
 * heading of an item.
 *
 * @param text - The file's text.
 * @param headings - The heading of each item that has one, by the item.
 */
export function openingItem(
  text: string,
  headings: ReadonlyMap<string, Pick<MarkdownHeading, 'start'>>,
): string | undefined {
  const [first] = [...headings].toSorted(([, one], [, other]) => one.start - other.start);
  if (first === undefined) {
    return undefined;
  }
  const [item, { start }] = first;
  return showsNothing(text, start) ? item : undefined;
}

/** Whether a file shows nothing before a place in it. */
const showsNothing = (text: string, place: number): boolean =>
  fromMarkdown(text.slice(frontMatter(text).end, place)).children.every(isUnseen);

/** The start of a table above the text of its first cell: the bar of its row, and a dash row over it. */
const TABLE_START = /(?:^\|.*\n)?^\| *(?![^])/m;

/**
 * The item whose own text opens a compiled file, above any heading that is typed in that text. None
 * where the item has a title in the file, or where the file shows something before the text.
 *
 * @param file - The file's text, with its marks.
 */
export function openingText({ text, marks }: BoundText): string | undefined {
  const [first] = marks.filter(ofKind('source')).toSorted((one, other) => one.start - other.start);
  if (first === undefined) {
    return undefined;
  }
  const { item, start } = first;
  const isTitled = marks.filter(ofKind('heading')).some(({ heading }) => heading === item);
  const from = TABLE_START.exec(text.slice(0, start))?.index ?? start;
  return !isTitled && showsNothing(text, from) ? item : undefined;
}
