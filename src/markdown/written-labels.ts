/** The labels that a compile writes for the footnotes of a file. */
import type { FootnoteDefinition, RootContent } from 'mdast';
import { notesReferredTo } from './meaning-kept.ts';

/**
 * The footnotes whose labels a compile writes as the file has them. It numbers its labels in the order
 * of the text, `cf1` first, and writes a footnote for each reference.
 *
 * @param nodes - The file's top-level blocks.
 * @param isHeld - Whether the project holds a footnote, and not its Markdown.
 */
export function ownLabels(
  nodes: readonly RootContent[],
  isHeld: (note: FootnoteDefinition) => boolean,
): Set<RootContent> {
  const held = nodes.filter((node) => node.type === 'footnoteDefinition').filter(isHeld);
  const ids = new Set(held.map(({ identifier }) => identifier));
  const referred = notesReferredTo(nodes).filter((id) => ids.has(id));
  return new Set(
    held.filter(
      ({ identifier, label }, at) =>
        label === `cf${at + 1}` &&
        referred[at] === identifier &&
        referred.lastIndexOf(identifier) === at,
    ),
  );
}
