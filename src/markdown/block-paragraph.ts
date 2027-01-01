/** A block of Markdown as a paragraph of the project, over the paragraph that it was. */
import { paragraphStyle, showsLevel } from './block-style.ts';
import { fenceLineIn } from './fence-words.ts';
import { holdsSomething } from './empty-sections.ts';
import { piecesOf } from './markdown-pieces.ts';
import type { TextBlock } from './markdown-tree.ts';
import type { ListShape } from '../edit/edit-lists.ts';
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { isNewTight, itemSpace, linesSpace, takesSpace } from './list-blocks.ts';
import type { Form } from './markdown-form.ts';
import { textSizes } from '../edit/text-sizes.ts';
import { same } from '../rtf/rich-text.ts';
import type { BlockShape, StyleRoles } from './style-mapping.ts';
import { joined, keptBlock, namedBlock, sideLines } from './paragraph-blocks.ts';
import { wrapsJoined } from './soft-wraps.ts';
import { seenOf } from './unshown-notes.ts';

/** The line breaks at the sides of a paragraph, for the block that it is now. They go with its last words. */
function sidesKept({ shape, atoms }: TextBlock, was: WrittenParagraph, roles: StyleRoles) {
  const isCleared = !atoms.some(holdsSomething) && keptBlock(was, roles).atoms.length > 0;
  return shape.kind === 'code' || isCleared ? undefined : sideLines(was, roles);
}

/** The header level of a heading. One that its style writes leaves the paragraph's own as it was. */
function levelOf(
  shape: BlockShape,
  style: string | undefined,
  was: WrittenParagraph | undefined,
  roles: StyleRoles,
): number | undefined {
  if (style !== undefined && style === was?.style && showsLevel(shape, was, roles)) {
    return was.level;
  }
  return shape.kind === 'heading' ? shape.depth : undefined;
}

/** What a list item's shape says of it as a paragraph. */
const listOf = ({ kind: _kind, ...list }: Extract<BlockShape, { kind: 'list' }>): ListShape => list;

/** A block as a paragraph: what Markdown cannot say comes from the paragraph it was. */
export function paragraphOf(
  block: TextBlock,
  was: WrittenParagraph | undefined,
  {
    roles,
    isHidden,
    isUnshown,
    fits,
    keepsWraps,
    sizes = textSizes([]),
  }: Pick<Form, 'roles' | 'isHidden' | 'isUnshown' | 'fits' | 'keepsWraps' | 'sizes'>,
  joins: WrittenParagraph | undefined,
): WrittenParagraph {
  const { shape, atoms } = block;
  // A cell in the place of a paragraph outside a table is new, so it takes no style from it.
  const styled = shape.kind === 'cell' && was?.cell === undefined ? undefined : was;
  const words = keepsWraps || block.raw ? atoms : wrapsJoined(atoms, was?.text);
  const sides = was && sidesKept(block, seenOf(was, isUnshown), roles);
  const isFenceLine = shape.kind === 'code' && shape.fenceLine === true && block.fence === true;
  const named = block.spaced ? undefined : paragraphStyle(block, styled, roles, joins, fits);
  const lineStyle = fenceLineIn(named ?? '');
  const inStyle = isFenceLine ? words.map((atom) => ({ ...atom, style: lineStyle })) : words;
  const all = sides ? [...sides.start, ...inStyle, ...sides.end] : inStyle;
  const pieces = piecesOf(all, was, roles, isHidden, isUnshown);
  const level = levelOf(shape, named, was, roles);
  const size = sizes(named, {
    text: pieces,
    ...(was?.look && was.style === named ? { look: was.look } : {}),
  });
  return {
    ...(named === undefined ? {} : { style: named }),
    ...(level === undefined ? {} : { level }),
    text: pieces,
    ...(shape.kind === 'list' ? { list: listOf(shape) } : {}),
    ...(block.spaced ||
    (fits !== undefined && takesSpace(block, was, joins, named)) ||
    isNewTight(block, was, joins, named)
      ? itemSpace(block, size)
      : {}),
    ...(block.linesAfter === undefined ? {} : linesSpace(block.linesAfter, size)),
  };
}

/**
 * Whether a block says what a paragraph says, so the paragraph stands as it was. An item that is to
 * take no style does not stand in one.
 */
export function unchanged(
  block: TextBlock,
  was: WrittenParagraph,
  { roles, isUnshown }: Pick<Form, 'roles' | 'isUnshown'>,
): boolean {
  const isNamed = block.atoms.some(({ name }) => name !== undefined);
  const { shape, atoms } = (isNamed ? namedBlock : keptBlock)(seenOf(was, isUnshown), roles);
  return (
    !(block.spaced && was.style !== undefined) &&
    same(block.shape, shape) &&
    same(joined(block.atoms).filter(holdsSomething), atoms)
  );
}
