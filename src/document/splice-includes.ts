/** Included documents in the text: their paragraphs in the place of each include. */
import type { LeftOut } from '../compile/left-out.ts';
import { showsWords } from './paragraph-frames.ts';
import type { IncludeNode, ResolvedNode, ResolvedParagraph } from './resolve-markup.ts';

/** The paragraphs of an include, each with its own styles and its own placeholders. */
function includedParagraphs({ paragraphs, of }: IncludeNode): ResolvedParagraph[] {
  const own = (content: ResolvedNode[]): ResolvedNode[] => [
    { kind: 'included', content, ...(of ? { of } : {}) },
  ];
  return paragraphs.map(({ row, nodes, ...paragraph }) =>
    row
      ? {
          ...paragraph,
          nodes,
          row: row.map((held) => ({ ...held, paragraphs: held.paragraphs.map(own) })),
        }
      : { ...paragraph, nodes: own(nodes) },
  );
}

/** The text of the last cell of the table that ends some paragraphs. A merged cell has none in its rest. */
const lastCellOf = (paragraphs: readonly ResolvedParagraph[]): ResolvedNode[] | undefined =>
  paragraphs
    .at(-1)
    ?.row?.findLast(({ merge }) => merge !== 'rest' && merge !== 'below')
    ?.paragraphs.at(-1);

/**
 * Puts an included document's paragraphs where its include is: the text before joins the first of
 * them, and the text after joins the last. A table stays apart from the text after it, unless the
 * project trims its documents: the text then joins the last cell, and the end of a paragraph style
 * stays under the table. Where a table
 * comes first, the text before joins its first cell, which leaves the table, and the rest of that row
 * goes, as Scrivener 3.5.2 compiles it.
 *
 * @param paragraph - The paragraph.
 * @param leftOut - Takes each include that loses text in the rest of a row.
 * @returns The paragraphs that go in its place.
 */
export function spliceIncludes(
  paragraph: ResolvedParagraph,
  leftOut: LeftOut | undefined,
): ResolvedParagraph[] {
  const spliced: ResolvedParagraph[] = [];
  let current: ResolvedParagraph | undefined = { ...paragraph, nodes: [] };
  // The text of the last cell of a table, where the text after the include goes on in it.
  let lastCell: ResolvedNode[] | undefined;
  for (const node of paragraph.nodes) {
    const endsStyle = node.kind === 'style' && node.scope === 'paragraph' && node.closing;
    if (node.kind !== 'include' && lastCell && !endsStyle) {
      lastCell.push(node);
      continue;
    }
    if (node.kind !== 'include') {
      current ??= { ...paragraph, nodes: [] };
      current.nodes.push(node);
      continue;
    }
    const included = includedParagraphs(node);
    const row = included[0]?.row;
    if (row && current?.nodes.some(showsWords)) {
      if (row.slice(1).some((cell) => cell.paragraphs.flat().some(showsWords))) {
        leftOut?.addInclude('placeholders-pages/include-table-row', node.source);
      }
      included.splice(0, 1, ...row[0]!.paragraphs.map((nodes) => ({ nodes })));
    }
    for (const [at, each] of included.entries()) {
      if (at === 0 && current && !each.row) {
        current = { ...current, nodes: [...current.nodes, ...each.nodes] };
        continue;
      }
      if (current && (at > 0 || current.nodes.length > 0)) {
        spliced.push(current);
      }
      if (each.row) {
        spliced.push(each);
      }
      current = each.row ? undefined : each;
    }
    lastCell = node.joinsLastCell ? lastCellOf(included) : undefined;
  }
  return current ? [...spliced, current] : spliced;
}
