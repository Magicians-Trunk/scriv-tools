/**
 * The style that a block of Markdown takes as a paragraph: the one its classification gives, the
 * one its shape means, or the one the paragraph it was had, where that meant nothing Markdown
 * shows. Text that more than one style, or no style, could make goes by the uncompile's settings.
 */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { ALERT_LINE_START } from './alert-line.ts';
import { languageStyle } from './fence-languages.ts';
import { heldName, heldStyle } from './held-styles.ts';
import { fenceLineStyle } from './fence-words.ts';
import type { TextBlock } from './markdown-tree.ts';
import { wordsOf } from './markdown-pieces.ts';
import { shapeOf } from './paragraph-blocks.ts';
import { fittedStyle } from './style-fits.ts';
import type { StyleFits } from './style-fits.ts';
import type { BlockShape, StyleRoles } from './style-mapping.ts';

/** The style that writes an alert of a kind, whatever the case of its letters, if the project has one. */
export const alertStyle = (alert: string | undefined, { alerts = {} }: StyleRoles) =>
  Object.keys(alerts).find((style) => alerts[style]!.toUpperCase() === alert?.toUpperCase());

/** The first line of an alert, and the style of the project that writes it. */
export interface AlertLine {
  /** The line, with its line break. */
  line: string;
  /** The name of the style. */
  style: string;
}

/**
 * The first line of an alert, in the text of its quote, if a style of the project writes alerts of that
 * kind. The line is no text of the paragraph. A kind that no style writes stays text of the quote.
 *
 * @param text - The text of the quote, without its quote marks.
 * @param roles - Which style means what.
 */
export function alertLineOf(text: string, roles: StyleRoles): AlertLine | undefined {
  const found = ALERT_LINE_START.exec(text);
  const style = alertStyle(found?.groups?.alert, roles);
  return found && style !== undefined ? { line: found[0], style } : undefined;
}

/** The style of the list of a shape's kind, bullets or numbers, if the project has one. */
const listStyleOf = (
  { ordered }: Extract<BlockShape, { kind: 'list' }>,
  { numbered, bullet }: StyleRoles,
): string | undefined => (ordered ? numbered : bullet);

/**
 * The style a shape means by itself: none for a paragraph, or for a list with no list style. An
 * inner item of a list has none, since a compile writes one in a list style with no indent.
 */
export function meantStyle(shape: BlockShape, roles: StyleRoles): string | undefined {
  if ('inList' in shape && shape.inList !== undefined) {
    const { inList, ...outside } = shape;
    return heldName(meantStyle(outside, roles), inList);
  }
  if (shape.kind === 'heading') {
    return roles.headings[shape.depth];
  }
  if (shape.kind === 'quote') {
    return alertStyle(shape.alert, roles) ?? roles.quote;
  }
  if (shape.kind === 'code' && shape.fenceLine) {
    return fenceLineStyle(roles);
  }
  if (shape.kind === 'code') {
    return shape.language === undefined ? roles.code : languageStyle(roles, shape.language);
  }
  if (shape.kind === 'list') {
    return shape.level > 0 ? undefined : listStyleOf(shape, roles);
  }
  return undefined;
}

/**
 * Whether a block in a list item starts with the text of a style by its indent alone. The file's indent
 * is not the format's, so the item that holds the block gives the level of its style. A block that no
 * item holds, such as code by its indent, has no style of a list item.
 *
 * @param shape - What kind of block it is.
 * @param style - The style whose text it starts with.
 * @param roles - Which style means what.
 */
export function isByIndent(shape: BlockShape, style: string, roles: StyleRoles): boolean {
  const inList = 'inList' in shape ? shape.inList : undefined;
  const held = heldStyle(style);
  return (
    held !== undefined &&
    (inList === undefined ||
      held.of === undefined ||
      held.level !== inList ||
      style === meantStyle(shape, roles))
  );
}

/**
 * Whether the hashes of a heading are the header level of the paragraph that it was, which the
 * compile writes. A paragraph in no style can take another level. One in a style has the style's.
 */
export const showsLevel = (
  shape: BlockShape,
  was: WrittenParagraph | undefined,
  { headerLevels }: StyleRoles,
): boolean =>
  shape.kind === 'heading' &&
  headerLevels !== undefined &&
  was !== undefined &&
  (was.style === undefined ? was.level !== undefined : headerLevels[was.style] === shape.depth);

/**
 * The style a block's shape means, or the one it had if that meant nothing Markdown shows. A new
 * list item takes the style of the list it `joins`, which a list need not have. So does an inner item in
 * no style that goes out to that list. An inner item takes none from an item of the outer list.
 */
function styleOf(
  shape: BlockShape,
  was: WrittenParagraph | undefined,
  roles: StyleRoles,
  joins: WrittenParagraph | undefined,
) {
  if (!was) {
    const isInner = shape.kind === 'list' && shape.level > 0;
    return joins && !(isInner && joins.list?.level === 0) ? joins.style : meantStyle(shape, roles);
  }
  if (showsLevel(shape, was, roles)) {
    return was.style;
  }
  const old = shapeOf(was, roles);
  // An item that stays in its kind of list keeps its style, which a list need not have. One that goes
  // in a level leaves the style of the list.
  if (old.kind === 'list' && shape.kind === 'list' && old.ordered === shape.ordered) {
    const goesIn = shape.level > 0 && old.level === 0;
    const goesOut = shape.level === 0 && old.level > 0;
    if (goesOut && was.style === undefined && joins?.list?.level === 0) {
      return joins.style;
    }
    return goesIn && was.style === listStyleOf(old, roles) ? undefined : was.style;
  }
  const meant = meantStyle(shape, roles);
  if (meant !== undefined) {
    return meant;
  }
  const oldStyle = old.kind === 'list' ? listStyleOf(old, roles) : meantStyle(old, roles);
  return old.kind === 'heading' || was.style === oldStyle ? undefined : was.style;
}

/** Whether a list item was in the style that makes a list of the other kind, bullets or numbers. */
const makesOtherList = (
  shape: BlockShape,
  was: WrittenParagraph | undefined,
  roles: StyleRoles,
): boolean =>
  shape.kind === 'list' &&
  was?.style !== undefined &&
  was.style === listStyleOf({ ...shape, ordered: !shape.ordered }, roles);

/** Whether an item in no style has a mark of the other kind now, bullets or numbers. */
const changesPlainMark = (shape: BlockShape, was: WrittenParagraph | undefined): boolean =>
  shape.kind === 'list' &&
  was?.list !== undefined &&
  was.style === undefined &&
  was.list.ordered !== shape.ordered;

/**
 * The style of a block as a paragraph. With `fits`, text that more than one style, or no style,
 * could make takes the style that the settings give it, as `fittedStyle` gives it.
 *
 * @param block - The block.
 * @param was - The paragraph that it came from, if any.
 * @param roles - Which style means what.
 * @param joins - The list item that a new list item joins, if any.
 * @param fits - The uncompile's settings, if the uncompile reads the block.
 */
export function paragraphStyle(
  block: TextBlock,
  was: WrittenParagraph | undefined,
  roles: StyleRoles,
  joins: WrittenParagraph | undefined,
  fits: StyleFits | undefined,
): string | undefined {
  fits?.texts?.next();
  const { shape, style } = block;
  const usual = style ?? styleOf(shape, was, roles, joins);
  if (fits === undefined || style !== undefined) {
    return usual;
  }
  if (fits.endsLists && changesPlainMark(shape, was)) {
    // The list style writes a line break after its list, and the other items are in no style.
    return undefined;
  }
  // A list's marker comes from the paragraph's list, not its style, so a list item with no style
  // compiles as one in its list style.
  const listStyle = shape.kind === 'list' ? meantStyle(shape, roles) : undefined;
  const startsList = was?.list === undefined && joins === undefined;
  const isOther = makesOtherList(shape, was, roles);
  const isNewItem = startsList || isOther;
  if (block.loose && isNewItem && listStyle !== undefined && fits.tight.has(listStyle)) {
    // The list style writes no empty line between the items, so it does not fit.
    return isOther ? undefined : was?.style;
  }
  if (block.loose && joins !== undefined && joins.style === undefined) {
    return undefined;
  }
  // Text in no style that becomes a list item has no style to keep.
  const original = isOther || (startsList && was?.style === undefined) ? undefined : was;
  return fittedStyle(block.alike, listStyle, original, fits, usual, () => wordsOf(block));
}
