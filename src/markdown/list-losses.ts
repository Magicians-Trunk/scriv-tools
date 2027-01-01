/** What a project can't hold of a list. */
import type { List, ListItem } from 'mdast';
import { indentUnder, isEvenIndent, itemMark } from '../document/markdown-style.ts';
import type { MarkdownStyle } from '../document/markdown-style.ts';
import type { RawReason } from './raw-reasons.ts';
import { goesOn, numberAt } from './split-lists.ts';

/** How far in the compile goes for a second paragraph of a list item: the columns of one tab. */
const ITEM_PARAGRAPH_COLUMNS = 4;

/** Whether an item holds more than one paragraph. */
const holdsParagraphs = ({ children }: ListItem): boolean =>
  children.filter(({ type }) => type === 'paragraph').length > 1;

/** Whether an item of a list, or of a list in it, holds more than one paragraph. */
export const hasItemParagraphs = ({ children }: List): boolean =>
  children.some(
    (item) =>
      holdsParagraphs(item) ||
      item.children.some((child) => child.type === 'list' && hasItemParagraphs(child)),
  );

/** What a project can't hold of the words of a list item, whose text starts at a column, if anything. */
const itemLoss = (item: ListItem, column: number, style: MarkdownStyle): RawReason | undefined =>
  holdsParagraphs(item) && isEvenIndent(style) && column > ITEM_PARAGRAPH_COLUMNS
    ? 'itemParagraph'
    : undefined;

/** What a project can't hold of the numbers of a list. */
export type NumberLoss = Extract<RawReason, 'listStart' | 'listNumbers'>;

/** A list on the way through a list, with how the compile numbered each level before it. */
interface ListPlace {
  /** The columns that its items go in by. */
  indent: number;
  level: number;
  /** The levels where a numbered list stands before it. */
  counted: Set<number>;
}

/**
 * What a project can't hold of the numbers of a list, if anything. A compile that writes no list's own
 * number starts each from 1, and counts a list inside a list on from the one before it at its level.
 */
function numbersLoss(
  list: List,
  { listNumbers }: MarkdownStyle,
  { level, counted }: ListPlace,
): NumberLoss | undefined {
  if (list.ordered !== true || listNumbers === 'own') {
    return undefined;
  }
  if (counted.has(level)) {
    return 'listNumbers';
  }
  counted.add(level);
  return list.start === 1 || goesOn(list) ? undefined : 'listStart';
}

/** What a project can't hold of the numbers of a list and of each list in it, each reason once. */
export function numberLosses(
  list: List,
  style: MarkdownStyle,
  place: ListPlace = { indent: 0, level: 0, counted: new Set() },
): NumberLoss[] {
  const own = numbersLoss(list, style, place);
  const inner = { ...place, level: place.level + 1 };
  const held = list.children
    .flatMap(({ children }) => children.filter((child) => child.type === 'list'))
    .flatMap((child) => numberLosses(child, style, inner));
  return [...new Set([...(own === undefined ? [] : [own]), ...held])];
}

/**
 * What a project can't hold of a list, if anything. An item is one paragraph, whose line breaks the
 * compile writes as more paragraphs of the item, each one tab in or as far in as the item's lists. The number of a list that goes on
 * after a block is no loss, since Markdown counts the items itself.
 */
export function listLoss(
  list: List,
  style: MarkdownStyle,
  place: ListPlace = { indent: 0, level: 0, counted: new Set() },
): RawReason | undefined {
  const { level, indent, counted } = place;
  const numbers = numbersLoss(list, style, place);
  if (numbers !== undefined) {
    return numbers;
  }
  for (const [at, item] of list.children.entries()) {
    const mark = itemMark(style, numberAt(list, at));
    const inner = { indent: indent + indentUnder(style, mark), level: level + 1, counted };
    const loss =
      itemLoss(item, indent + mark.length + 1, style) ??
      item.children
        .map((child) => (child.type === 'list' ? listLoss(child, style, inner) : undefined))
        .find((each) => each !== undefined);
    if (loss !== undefined) {
      return loss;
    }
  }
  return undefined;
}
