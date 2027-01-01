/** The places of Markdown blocks in a text, where each block is read from a piece of it. */
import type { Nodes, RootContent } from 'mdast';
import { markdownTree } from '../markdown/markdown-tree.ts';
import { heldPlace } from '../markdown/split-lists.ts';

/** A place in a text, as a Markdown tree gives it: its line, column and offset. */
type Point = NonNullable<Nodes['position']>['start'];

/** The place of an offset in a text, as a Markdown tree gives a place: its line, column and offset. */
export function pointAt(text: string, offset: number): Point {
  const before = text.slice(0, offset);
  const lines = before.split('\n');
  return { line: lines.length, column: lines.at(-1)!.length + 1, offset };
}

/** A place in a piece of a text, moved on to the text, where the piece starts at `start`. */
const movedOn = ({ line, column, offset }: Point, start: Point): Point => ({
  line: line + start.line - 1,
  column: line === 1 ? column + start.column - 1 : column,
  offset: offset! + start.offset!,
});

/**
 * Moves the places of a node, and of each node in it, on to the text that holds the piece it was
 * read from. The piece starts at `start` in that text.
 */
function moveOn(node: Nodes, start: Point): void {
  const { start: first, end } = node.position!;
  node.position = { start: movedOn(first, start), end: movedOn(end, start) };
  if ('children' in node) {
    for (const child of node.children) {
      moveOn(child, start);
    }
  }
}

/**
 * The top-level blocks of a piece of a text, from `from` to `to`, with their places in the text. A
 * block starts at the start of its line, with the spaces that indent it, so that a change to them
 * alone is a change. A heading starts at its hashes, which the text around a title goes by, but for one
 * that a list item holds.
 */
export function blocksIn(text: string, from: number, to: number, isMdx = false): RootContent[] {
  const { children } = markdownTree(text.slice(from, to), false, [], isMdx);
  const start = pointAt(text, from);
  for (const node of children) {
    moveOn(node, start);
    if (node.type !== 'heading' || heldPlace(node) !== undefined) {
      const { line, column, offset } = node.position!.start;
      const indent = Math.min(column - 1, offset! - from);
      node.position!.start = { line, column: column - indent, offset: offset! - indent };
    }
  }
  return children;
}
