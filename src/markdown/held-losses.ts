/** What a project can't hold of a block that a list item holds, and how far in such a block goes. */
import type { RootContent } from 'mdast';
import { indentUnder, isEvenIndent, itemMark } from '../document/markdown-style.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { ClassifiedConstruct, ClassifyReading } from './classify-constructs.ts';
import { heldName, LEVEL_COLUMNS, styleIn } from './held-styles.ts';
import { isAlert } from './meaning-kept.ts';
import type { RawReason } from './raw-reasons.ts';
import { isLongQuote } from './markdown-tree.ts';
import { movedLines } from './raw-lines.ts';
import { heldPlace, numberAt } from './split-lists.ts';
import type { HeldPlace, LostWords } from './split-lists.ts';
import type { StyleRoles } from './style-mapping.ts';

/** The most columns past the text of an item that a block of the item can start at. */
const MOST_PAST = 3;

/** The column that the text of an item starts at, where each level goes in by the same columns. */
const textColumn = ({ level, numbers }: HeldPlace, style: MarkdownStyle): number =>
  LEVEL_COLUMNS * (level - 1) + itemMark(style, numbers.at(-1)).length + 1;

/** The columns that the compile writes before a block that a list item holds. */
export const writtenColumns = ({ numbers }: HeldPlace, style: MarkdownStyle = {}): number =>
  numbers.reduce<number>((sum, number) => sum + indentUnder(style, itemMark(style, number)), 0);

/**
 * How many columns raw markup in a list item goes further in than in the file, so that the compile
 * writes it in the item. With an even indent, none where the item's text starts there, or a little before.
 *
 * @param place - Where the markup stands.
 * @param columns - The columns before it in the file.
 * @param style - How the compile writes the marks of lists.
 */
function movedColumns(place: HeldPlace, columns: number, style: MarkdownStyle = {}): number {
  const past = columns - textColumn(place, style);
  return isEvenIndent(style) && past >= 0 && past <= MOST_PAST
    ? 0
    : writtenColumns(place, style) - columns;
}

/** The columns that a tab goes on to the next of. */
const TAB_STOP = 4;

/** The space before a line, with as many spaces as each tab in it takes. */
const inSpaces = (space: string): string =>
  Array.from(space).reduce(
    (all, character) =>
      character === '\t'
        ? all.padEnd((Math.floor(all.length / TAB_STOP) + 1) * TAB_STOP)
        : `${all} `,
    '',
  );

/** The mark that starts a list item, with the spaces before it. */
const ITEM_MARK = /^([ \t]*)(?:[-*+]|\d{1,9}[.)])/;

/**
 * Raw markup of a file as the project holds it: as it stands, or in a list as far in as the compile
 * writes what stands beside it. An item takes the mark that the compile gives an item, since Markdown
 * starts another list at another mark.
 *
 * @param node - The node that comes in as raw markup, which a list item holds.
 * @param text - Its text in the file, with the spaces before it.
 * @param columns - The spaces and tabs before it in the file.
 * @param style - How the compile writes the marks of lists.
 */
export function rawInList(
  node: RootContent,
  text: string,
  columns: number,
  style: MarkdownStyle = {},
): string {
  const place = heldPlace(node)!;
  if (text.slice(0, columns).includes('\t')) {
    const even = text.replaceAll(new RegExp(`^[ \\t]{1,${columns}}`, 'gm'), inSpaces);
    return rawInList(node, even, inSpaces(text.slice(0, columns)).length, style);
  }
  if (node.type !== 'list') {
    return movedLines(text, movedColumns(place, columns, style));
  }
  const mark = itemMark(style, numberAt(node, 0));
  return movedLines(
    text.replace(ITEM_MARK, (_, spaces: string) => `${spaces}${mark}`),
    writtenColumns(place, style) - columns,
  );
}

/** The style that a held block takes from the one that it has outside a list. */
const likeStyle = (type: 'paragraph' | 'blockquote' | 'code', { quote, code }: StyleRoles) =>
  ({ paragraph: undefined, blockquote: quote, code })[type];

/** What a project can't hold of a block that a list item holds, if anything. */
export function heldLoss(
  body: string,
  { model, roles }: Pick<ClassifyReading, 'model' | 'roles'>,
  node: RootContent,
): RawReason | undefined {
  const place = heldPlace(node);
  if (place === undefined) {
    return undefined;
  }
  if (node.type === 'html') {
    return 'html';
  }
  if (node.type === 'list') {
    return place.why;
  }
  const { type } = node;
  const isHeld = type === 'paragraph' || type === 'blockquote' || type === 'code';
  if (!isHeld || isAlert(node, body)) {
    return 'itemBlock';
  }
  if (isLongQuote(node)) {
    return 'itemQuote';
  }
  const { format } = model;
  if (styleIn(format, heldName(likeStyle(type, roles), place.level)) === undefined) {
    return 'itemFormat';
  }
  const style = format.markdown ?? {};
  // A long number would stand past the indent of the block.
  return isEvenIndent(style) && textColumn(place, style) > LEVEL_COLUMNS * place.level
    ? 'itemParagraph'
    : undefined;
}

/**
 * What a project can't hold of the words of list items, by where they start after a place in the file, from
 * the constructs of a classification.
 */
export const lostWordsIn = (constructs: readonly ClassifiedConstruct[], from: number): LostWords =>
  new Map(
    constructs.flatMap(({ kind, isItem, place, why }): [number, RawReason][] =>
      why !== undefined && (kind === 'paragraph' || isItem) ? [[place.start - from, why]] : [],
    ),
  );
