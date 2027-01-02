/** How deep in a list a paragraph stands, where the Markdown of its item can't show it. */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { TextBlock } from './markdown-tree.ts';
import { shapeOf } from './paragraph-blocks.ts';
import type { BlockShape, StyleRoles } from './style-mapping.ts';

/** The depth of a shape in a list. */
function depthOf(shape: BlockShape): number | undefined {
  if (shape.kind === 'list') {
    return shape.level;
  }
  return 'inList' in shape ? shape.inList : undefined;
}

/** The depth that Markdown shows of a shape with so many levels of a list above it. */
function shownDepth(shape: BlockShape, open: number): number | undefined {
  const depth = depthOf(shape);
  if (depth === undefined || depth <= open) {
    return depth;
  }
  return shape.kind === 'list' ? open : undefined;
}

/** A depth in a list that a paragraph of a kind has, and the one that its Markdown shows. */
interface HiddenDepth {
  kind: BlockShape['kind'];
  own: number;
  shown: number | undefined;
}

/**
 * The depth of each paragraph that its Markdown can't show. Markdown puts an item under an item right
 * above it alone, so an inner item after other text reads as an outer one.
 */
function hiddenDepths(
  before: readonly WrittenParagraph[],
  roles: StyleRoles,
): Map<WrittenParagraph, HiddenDepth> {
  const hidden = new Map<WrittenParagraph, HiddenDepth>();
  let open = 0;
  for (const paragraph of before.filter(({ text }) => text.length > 0)) {
    const shape = shapeOf(paragraph, roles);
    const own = depthOf(shape);
    const shown = shownDepth(shape, open);
    if (own !== undefined && own !== shown) {
      hidden.set(paragraph, { kind: shape.kind, own, shown });
    }
    open = (shown ?? 0) + Number(shape.kind === 'list');
  }
  return hidden;
}

/** The blocks of an item's Markdown, each as deep in a list as its paragraph where the Markdown can't show that. */
export function withHiddenDepths(
  blocks: readonly TextBlock[],
  before: readonly WrittenParagraph[],
  was: (at: number) => WrittenParagraph | undefined,
  roles: StyleRoles,
): TextBlock[] {
  const hidden = hiddenDepths(before, roles);
  return blocks.map((block, at) => {
    const paragraph = was(at);
    const depth = paragraph && hidden.get(paragraph);
    return depth !== undefined &&
      depth.kind === block.shape.kind &&
      depth.shown === depthOf(block.shape)
      ? { ...block, shape: withDepth(block.shape, depth.own) }
      : block;
  });
}

/** A shape at another depth in a list. */
function withDepth(shape: BlockShape, depth: number): BlockShape {
  const held = { inList: depth };
  return shape.kind === 'list' ? { ...shape, level: depth } : { ...shape, ...held };
}
