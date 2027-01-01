/** The tables of a Markdown tree in one form, where two forms of a table mean the same. */
import type { Root, RootContent, Table } from 'mdast';

/**
 * A table with each column that has no alignment at the left, as Markdown shows it, and each row
 * with as many cells as the heading row has: Markdown reads a cell that a row lacks as an empty one.
 */
function evenTable(table: Table): Table {
  const align = table.align!.map((side) => side ?? 'left');
  const children = table.children.map((row) => {
    const missing = Math.max(0, align.length - row.children.length);
    const empty = Array.from({ length: missing }, () => ({
      type: 'tableCell' as const,
      children: [],
    }));
    return { ...row, children: [...row.children, ...empty] };
  });
  return { ...table, align, children };
}

/** A tree with each of its top-level tables in one form. */
export const evenTables = ({ children, ...tree }: Root): Root => ({
  ...tree,
  children: children.map((node): RootContent => (node.type === 'table' ? evenTable(node) : node)),
});
