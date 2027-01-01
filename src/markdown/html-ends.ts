/**
 * Where HTML ends in a compiled file, in a format that writes each paragraph on its own line. Markdown
 * ends most HTML at an empty line alone, so it reads the lines after such HTML as HTML too. The marks
 * of the compile tell which lines are raw markup.
 */
import type { PhrasingContent, Table } from 'mdast';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { frontMatter } from './front-matter.ts';
import { markdownTree } from './markdown-tree.ts';
import { spanOf } from './typed-places.ts';

/** A place where raw markup ends in a compiled file, with no empty line after it. */
export interface HtmlEnd {
  end: number;
  /** Whether Markdown reads HTML there, and not a paragraph. */
  isHtml: boolean;
  /**
   * Whether only the file can tell that the markup ends there. What is below it is raw markup too, so the
   * project can hold it as a line of the same markup, or as a block after it.
   */
  isByFile: boolean;
  /** Whether raw markup starts below the place, and text ends there. */
  isStart?: true;
}

/** The kinds of nodes that make a paragraph come in as raw markup, beside a link with a title. */
const RAW_PHRASING: ReadonlySet<string> = new Set(['image', 'html', 'break', 'delete']);

/** Whether a node of a paragraph makes it come in as raw markup, by itself. */
const isRawPhrasing = (node: PhrasingContent): boolean =>
  RAW_PHRASING.has(node.type) || (node.type === 'link' && Boolean(node.title));

/** The start of an HTML tag that closes an element. */
const CLOSES = '</';

/** Whether a node of a paragraph goes over a line end with its marks. */
const isOverLines = ({ type, position }: PhrasingContent) =>
  (type === 'strong' || type === 'emphasis') && position!.start.line < position!.end.line;

/**
 * Whether a text starts with a block that is raw markup by its first line, or by the table right below
 * it. Plain words and a tag that closes an element can be the rest of the markup above them.
 */
function startsRaw(markdown: string): boolean {
  const { children } = markdownTree(markdown);
  const [node, below] = [children[0]!, children[1]];
  if (node.type === 'html') {
    return !node.value.startsWith(CLOSES);
  }
  return (
    node.type !== 'paragraph' ||
    node.children.some((each) => isRawPhrasing(each) && each.position!.start.line === 1) ||
    (below?.type === 'table' && node.children.some(isOverLines))
  );
}

/**
 * Whether raw markup in the lines of a table starts a block of its own: another table, or a line of
 * one cell in a table of more. Each other line is a row, which is a line of the same markup.
 */
function startsPastTable({ align, children }: Table, start: number, markdown: string): boolean {
  if (markdownTree(markdown).children[0]!.type === 'table') {
    return true;
  }
  const row = children.find((each) => spanOf(each).start === start);
  return align!.length > 1 && row?.children.length === 1 && startsRaw(markdown);
}

/** What a line of text right below goes on in, as Markdown reads it. */
const GOES_ON: ReadonlySet<string> = new Set(['html', 'list', 'table', 'blockquote']);

/** Whether a text is lines of a quote, each with the quote's mark. */
const isQuoted = (markdown: string) => markdownTree(markdown).children[0]?.type === 'blockquote';

/**
 * The end of each raw paragraph that Markdown reads as one block with the paragraph after it, and
 * that of each text that Markdown reads as one with the raw markup after it. An end stands between two
 * blocks of the project, and never between two rows of a table or two lines of a quote.
 */
export function htmlEnds({ text, marks }: BoundText): HtmlEnd[] {
  const from = frontMatter(text).end;
  const blocks = markdownTree(text.slice(from)).children;
  const owns = new Set(marks.filter(ofKind('own')).map(({ start }) => start));
  const paragraphs = marks.filter(ofKind('source'));
  return paragraphs.slice(1).flatMap((next, at): HtmlEnd[] => {
    const { isRaw, start, end } = paragraphs[at]!;
    const block = blocks.find((node) => {
      const place = spanOf(node);
      return place.start + from < end && end < place.end + from;
    });
    if (block === undefined || next.start !== end + 1) {
      return [];
    }
    const isTyped = next.isRaw === true && owns.has(next.start);
    const isHtml = block.type === 'html';
    const below = text.slice(next.start);
    if (isRaw !== true) {
      // Raw markup starts right below text. A line of the text can be a line of the markup too.
      const isStart =
        isTyped &&
        (block.type === 'paragraph' || (block.type === 'blockquote' && !isQuoted(below)));
      return isStart ? [{ end, isHtml, isByFile: true, isStart }] : [];
    }
    if (block.type === 'blockquote' && (isTyped || isQuoted(text.slice(start, end)))) {
      return [];
    }
    if (isTyped) {
      const isOwn =
        block.type === 'table'
          ? startsPastTable(block, next.start - from, below)
          : (GOES_ON.has(block.type) || block.type === 'paragraph') && startsRaw(below);
      return isOwn ? [{ end, isHtml, isByFile: true }] : [];
    }
    return GOES_ON.has(block.type) ? [{ end, isHtml, isByFile: false }] : [];
  });
}

/** A text with an empty line at each of some line ends, and the place in the text of one in it. */
export function withEmptyLines(
  text: string,
  ends: readonly number[],
): { text: string; placeOf: (place: number) => number } {
  let [spaced, from] = ['', 0];
  const added: number[] = [];
  for (const end of ends) {
    spaced += `${text.slice(from, end)}\n`;
    added.push(spaced.length);
    from = end;
  }
  return {
    text: spaced + text.slice(from),
    placeOf: (place) => place - added.filter((each) => each <= place).length,
  };
}
