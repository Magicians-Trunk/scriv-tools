/**
 * The Markdown of a file's lists with the marks and the columns that the compile writes. A second ingest
 * puts blocks of the file between blocks of the compile, and Markdown reads one list only where the
 * marks and the columns of its parts agree.
 */
import type { List, RootContent } from 'mdast';
import { indentUnder, itemMark } from '../document/markdown-style.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import { rawInList } from './held-losses.ts';
import { movedLines } from './raw-lines.ts';
import { goesOn, heldPlace, numberAt } from './split-lists.ts';

/** The spaces before a text, and the mark of a list item after them. */
const [INDENT, MARK] = [/^[ \t]*/, /^([ \t]*)([-*+]|\d{1,9}[.)])(?=[ \t]|$)/];

/** An item of a list: its line and column in the file, and the column and mark that the compile gives it. */
interface OwnItem {
  line: number;
  from: number;
  to: number;
  mark: string;
  /** It goes on from the part above, and holds only the parts of the lists in it. */
  isAbove: boolean;
}

/** The items of a list and of the lists in it, in the order of the text. */
const itemsOf = (list: List, style: MarkdownStyle, to = 0): OwnItem[] =>
  list.children.flatMap((item, at) => {
    const mark = itemMark(style, numberAt(list, at));
    const inner = item.children.flatMap((child) =>
      child.type === 'list' ? itemsOf(child, style, to + indentUnder(style, mark)) : [],
    );
    const { line, column } = item.position!.start;
    return [{ line, from: column - 1, to, mark, isAbove: goesOn(item) }, ...inner];
  });

/**
 * The text of a list, or of the lists that Markdown reads as one, with the marks and the columns of the
 * compile. The text can have fewer lines than the lists in the file, since the lines that a paragraph wraps to
 * are joined in it.
 */
export function listInMarks(
  lists: readonly List[],
  text: string,
  style: MarkdownStyle = {},
): string {
  const items = lists.flatMap((list) => itemsOf(list, style)).filter(({ isAbove }) => !isAbove);
  // An item on the line of the one above it has no line of its own to move.
  if (items.some(({ line }, at) => line === items[at - 1]?.line)) {
    return text;
  }
  let next = 0;
  let moved = 0;
  return text
    .split('\n')
    .map((line) => {
      const [whole = '', indent = '', mark = ''] = MARK.exec(line) ?? [];
      const item = items[next];
      if (whole === '' || item === undefined || indent.length !== item.from) {
        return movedLines(line, moved);
      }
      next += 1;
      moved = item.to + item.mark.length - whole.length;
      return `${' '.repeat(item.to)}${item.mark}${line.slice(indent.length + mark.length)}`;
    })
    .join('\n');
}

/**
 * The text of a list, of a part of one, or of a block that a list item holds, as the compile would write
 * its marks and its columns. Any other text stays, and so does a list with no block in it, since its
 * marks can part it from the list beside it.
 *
 * @param node - The block.
 * @param next - The block after it, if any.
 * @param text - Its text, with the spaces before it.
 * @param style - How the compile writes the marks of lists.
 */
export function inOwnMarks(
  node: RootContent,
  next: RootContent | undefined,
  text: string,
  style: MarkdownStyle = {},
): string {
  if (heldPlace(node) !== undefined) {
    return rawInList(node, text, INDENT.exec(text)![0].length, style);
  }
  const isPart = node.type === 'list' && (goesOn(node) || (next && heldPlace(next)) !== undefined);
  return isPart ? listInMarks([node], text, style) : text;
}
