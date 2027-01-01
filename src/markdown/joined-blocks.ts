/** The blocks that a project would join to the block before them, with no empty paragraph between. */
import type { RootContent } from 'mdast';
import type { CompileWriting } from './compile-writing.ts';
import { joinsBefore } from './meaning-kept.ts';
import { heldPlace } from './split-lists.ts';

/** A block that comes in with a form of its own. */
export interface BesideBlock {
  node: RootContent;
  /** The style that its text gives its nearest paragraph, if any. */
  style: string | undefined;
}

/**
 * Whether a project joins two blocks side by side: two quotes, two tables or two code blocks in one
 * style, a quote whose mark the compile writes on the line before the next quote, or a style that
 * writes text once around a run of its paragraphs. An empty paragraph between the two parts them. It
 * parts no two lists, since Markdown reads the two as one list with it. A block in a list item is in a
 * style of its own level, so it joins none of another level.
 *
 * @param one - The first block, with the style of its last paragraph.
 * @param next - The second block, with the style of its first paragraph.
 * @param writing - How the compile writes text.
 */
export function joinInProject(one: BesideBlock, next: BesideBlock, writing: CompileWriting) {
  const held = heldPlace(one.node);
  if (held !== undefined && held.level !== heldPlace(next.node)?.level) {
    return false;
  }
  const areQuotes = one.node.type === 'blockquote' && next.node.type === 'blockquote';
  if (areQuotes && writing.breaksOfStyle(one.style).run === 0) {
    return true;
  }
  if (one.style !== next.style) {
    return false;
  }
  return (
    (next.node.type !== 'list' && joinsBefore(next.node, one.node)) ||
    (!writing.keepsReturns && one.style !== undefined && writing.writesOnce(one.style))
  );
}
