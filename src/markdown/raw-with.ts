/** The blocks that come in as raw markup with others, so that what those refer to stays defined. */
import type { Nodes, RootContent } from 'mdast';
import { namedDefinition } from './link-references.ts';
import { notesReferredTo } from './meaning-kept.ts';
import { COMPILE_LABEL } from './written-marks.ts';

/** The link definitions that a node refers to, by identifier. */
export const linksReferredTo = (node: Nodes): string[] => [
  ...[namedDefinition(node) ?? []].flat(),
  ...('children' in node ? node.children.flatMap(linksReferredTo) : []),
];

/**
 * The blocks that come in as raw markup where some do. A raw block refers to its definitions by their
 * names, so each definition that it refers to is raw. Each other block that refers to a raw footnote
 * is raw too, since the project would hold its text a second time. Where a raw footnote has a label
 * that the compile can write, each footnote is raw, so that no two get one label. A link outside
 * holds its address itself.
 *
 * @param nodes - The top-level blocks of a file.
 * @param raw - The blocks that are raw for a reason of their own.
 * @returns Those blocks, and each that is raw with them.
 */
export function rawWith(
  nodes: readonly RootContent[],
  raw: readonly RootContent[],
): Set<RootContent> {
  const found = new Set(raw);
  for (let size = 0; size < found.size;) {
    size = found.size;
    const blocks = [...found];
    const links = new Set(blocks.flatMap(linksReferredTo));
    const defined = blocks.flatMap((node) =>
      node.type === 'footnoteDefinition' ? [node.identifier] : [],
    );
    const notes = new Set([...notesReferredTo(blocks), ...defined]);
    const isEach = [...notes].some((note) => COMPILE_LABEL.test(note));
    const isRaw = (note: string) => isEach || notes.has(note);
    for (const node of nodes) {
      if (
        (node.type === 'definition' && links.has(node.identifier)) ||
        (node.type === 'footnoteDefinition' && isRaw(node.identifier)) ||
        notesReferredTo([node]).some(isRaw)
      ) {
        found.add(node);
      }
    }
  }
  return found;
}
