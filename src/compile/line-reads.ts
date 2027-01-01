/** What Markdown reads in one line or one block of a text, read once in a run. */
import type { Nodes } from 'mdast';
import { markdownTree } from '../markdown/markdown-tree.ts';
import { RunReads } from '../markdown/run-reads.ts';

/** What the compile starts each row of a table with. */
export const TABLE_ROW = '|';

/** Whether the block at a place in the text reads as a table. */
export function startsTable(text: string, at: number): boolean {
  if (!text.startsWith(TABLE_ROW, at)) {
    return false;
  }
  const end = text.indexOf('\n\n', at);
  const block = text.slice(at, end < 0 ? text.length : end);
  return tablesRead.of(block, () => markdownTree(block).children[0]?.type === 'table');
}

/** Whether each block that starts with a bar reads as a table. */
const tablesRead = new RunReads<boolean>();

/**
 * Whether the text after a text goes on in its line, as Markdown reads it: inside a heading or a
 * paragraph that the line starts, such as after `# `, and not after a quote's mark alone.
 */
export function goesOn(before: string): boolean {
  const line = before.slice(before.lastIndexOf('\n') + 1);
  return startsRead.of(line, () => lineGoesOn(line));
}

/** Whether the text after each start of a line goes on in it. */
const startsRead = new RunReads<boolean>();

/** Whether the text after the start of a line goes on in the line, as Markdown reads it. */
function lineGoesOn(line: string): boolean {
  let node: Nodes = markdownTree(`${line}x`).children.at(-1)!;
  while (node.type === 'blockquote' || node.type === 'list' || node.type === 'listItem') {
    node = node.children.at(-1)!;
  }
  const isWords = node.type === 'heading' || node.type === 'paragraph';
  return isWords && node.position!.start.offset! < line.length;
}
