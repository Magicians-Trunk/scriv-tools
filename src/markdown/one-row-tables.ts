/**
 * The tables of one row. The compile writes such a table as Scrivener 3.5.2 does: its alignment row,
 * and its one row under it. GitHub's Markdown reads a table only where a heading row stands first, so
 * the read here puts a heading row above the alignment row, and takes it out of the tree again.
 */
import type { Nodes, Root, Table } from 'mdast';

/** A place in a text, as a node of a tree has it. */
type Point = NonNullable<Nodes['position']>['start'];

/** An alignment row with a row right under it, as the source of the paragraph that Markdown reads. */
const NO_HEADING = /^(?<alignments>\|(?:[ \t]*:?-+:?[ \t]*\|)+[ \t]*\n)[ \t]*\|/;

/** Text put in a Markdown at a place. */
interface Added {
  at: number;
  text: string;
}

/** Each heading row that the tables of one row in a tree lack, a copy of the alignment row. */
const headingsLacked = ({ children }: Root, markdown: string): Added[] =>
  children.flatMap(({ type, position }) => {
    const at = position!.start.offset!;
    const row =
      type === 'paragraph' ? NO_HEADING.exec(markdown.slice(at, position!.end.offset)) : null;
    return row ? [{ at, text: row.groups!.alignments! }] : [];
  });

/** How much text the additions put before each one, and after the last. */
function shifts(added: readonly Added[]): number[] {
  const before = [0];
  for (const { text } of added) {
    before.push(before.at(-1)! + text.length);
  }
  return before;
}

/** A place in a text with some lines above it taken out, by their length and their count. */
const without = ({ line, column, offset }: Point, length: number, lines: number): Point => ({
  line: line - lines,
  column,
  offset: offset! - length,
});

/** Moves a node and all in it to where the Markdown has them with no addition. */
function moveBack(node: Nodes, length: number, lines: number): void {
  const { start, end } = node.position!;
  node.position = { start: without(start, length, lines), end: without(end, length, lines) };
  if ('children' in node) {
    for (const child of node.children) {
      moveBack(child, length, lines);
    }
  }
}

/** Whether a table starts with its heading row, and not with its alignment row. */
export const startsWithHeading = ({ children, position }: Table): boolean =>
  children[0]!.position!.start.line === position!.start.line;

/** Whether a table is a heading row alone, over its alignment row. */
export const isHeadingAlone = (table: Table): boolean =>
  table.children.length === 1 && startsWithHeading(table);

/** Whether the rows of a table stand as the compile writes them: one alone is under its alignment row. */
export const standsAsCompiled = (table: Table): boolean =>
  startsWithHeading(table) === table.children.length > 1;

/**
 * Markdown as a tree, where an alignment row with a row right under it is a table of that row. The
 * table starts at its alignment row. Each line right under the row is a row too, as in any table.
 *
 * @param markdown - The Markdown.
 * @param begun - The places where a line goes on, by offset.
 * @param read - Reads a Markdown, with such places in it.
 */
export function withOneRowTables(
  markdown: string,
  begun: readonly number[],
  read: (markdown: string, begun: readonly number[]) => Root,
): Root {
  const tree = read(markdown, begun);
  const added = headingsLacked(tree, markdown);
  if (added.length === 0) {
    return tree;
  }
  const lengths = shifts(added);
  const starts = [0, ...added.map(({ at }) => at)];
  const full = starts
    .map((at, index) => (added[index - 1]?.text ?? '') + markdown.slice(at, starts[index + 1]))
    .join('');
  const places = begun.map(
    (place) => place + lengths[added.filter(({ at }) => at <= place).length]!,
  );
  const whole = read(full, places);
  let passed = 0;
  for (const node of whole.children) {
    const start = without(node.position!.start, lengths[passed]!, passed);
    const isTable = node.type === 'table' && start.offset === added[passed]?.at;
    if (isTable) {
      node.children.shift();
      passed += 1;
    }
    moveBack(node, lengths[passed]!, passed);
    if (isTable) {
      node.position!.start = start;
    }
  }
  return { ...whole, position: tree.position! };
}
