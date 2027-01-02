/** The empty lines between the items of a Markdown list. */
import type { List, ListItem, RootContent } from 'mdast';
import type { CompileWriting } from './compile-writing.ts';
import type { Block, TextBlock } from './markdown-tree.ts';

/** The lines that an item's own words start and end on. */
interface ItemLines {
  first: number;
  last: number;
}

/** The lines of a node. */
const linesOf = ({ position }: ListItem | ItemBlock): ItemLines => ({
  first: position!.start.line,
  last: position!.end.line,
});

/** A block that a list item holds. */
type ItemBlock = ListItem['children'][number];

/**
 * The blocks of a list item in the parts that each come in as one paragraph: the paragraphs that
 * follow each other, and each other block alone. With `isParted`, each paragraph is alone too.
 */
export function itemParts({ children }: ListItem, isParted = false): ItemBlock[][] {
  const parts: ItemBlock[][] = [];
  for (const child of children) {
    const last = parts.at(-1);
    if (!isParted && child.type === 'paragraph' && last?.[0]!.type === 'paragraph') {
      last.push(child);
    } else {
      parts.push([child]);
    }
  }
  return parts;
}

/** The lines of each item of a list, and of each part of it that comes in as one paragraph. */
export const itemLines = ({ children }: List, isParted = false): ItemLines[] =>
  children.flatMap((item) =>
    item.children.length === 0
      ? [linesOf(item)]
      : itemParts(item, isParted).flatMap((part) => {
          const [first] = part;
          return first!.type === 'list'
            ? itemLines(first, isParted)
            : [{ first: linesOf(first!).first, last: linesOf(part.at(-1)!).last }];
        }),
  );

/**
 * Whether an empty line stands after each item of a list and of the lists in it, but the last. An
 * item of more than one part counts as one for each.
 */
export function listGaps(list: List, isParted = false): boolean[] {
  const rows = itemLines(list, isParted);
  return rows.slice(1).map(({ first }, at) => first - rows[at]!.last > 1);
}

/** Whether a list of numbers has bullets in it, or a list of bullets has numbers. */
export const mixesKinds = ({ ordered, children }: List): boolean =>
  children.some((item) =>
    item.children.some(
      (child) => child.type === 'list' && (child.ordered !== ordered || mixesKinds(child)),
    ),
  );

/** Whether an item of a list has a list in it. The inner items take no list style, so the list has two looks. */
export const holdsList = ({ children }: List): boolean =>
  children.some((item) => item.children.some(({ type }) => type === 'list'));

/**
 * The blocks of a list's items, each loose where an empty line comes after it. The last one is loose
 * where any other is.
 */
export function looseItems(
  list: List,
  blocks: readonly TextBlock[],
  isParted = false,
): TextBlock[] {
  const gaps = listGaps(list, isParted);
  return blocks.map((block, at) =>
    (gaps[at] ?? gaps.includes(true)) ? { ...block, loose: true } : block,
  );
}

/**
 * Whether the items of a list would be in more than one run of a list style: an item with an empty line
 * after it takes no style, no inner item takes one, and a list of numbers with bullets in it takes two.
 */
const partsItsRun = (blocks: readonly TextBlock[]): boolean =>
  blocks.some(({ loose, shape }) => loose || (shape.kind === 'list' && shape.level > 0)) ||
  new Set(blocks.map(({ shape }) => shape.kind === 'list' && shape.ordered)).size > 1;

/** Whether each block has a space of its own, since it takes no list style, which would end the list there. */
export function spacedItems(
  blocks: readonly TextBlock[],
  { spaces, endsLists }: Pick<CompileWriting, 'spaces' | 'endsLists'>,
): boolean[] {
  const areAll = spaces && endsLists && partsItsRun(blocks);
  return blocks.map(({ loose }) => areAll || (spaces && loose === true));
}

/** Whether a node is a list with an empty line between it and a list of the other kind. */
const endsBeforeOther = (node: RootContent, next: RootContent | undefined): boolean =>
  node.type === 'list' &&
  next?.type === 'list' &&
  node.ordered !== next.ordered &&
  next.position!.start.line - node.position!.end.line > 1;

/**
 * The blocks of a node, whose last one says so where the node is a list with an empty line between it and
 * a list of the other kind.
 */
export const withListEnd = (
  blocks: readonly Block[],
  node: RootContent,
  next: RootContent | undefined,
): Block[] =>
  endsBeforeOther(node, next)
    ? blocks.map((block, at) =>
        at === blocks.length - 1 && block.kind === 'text' ? { ...block, endsList: true } : block,
      )
    : [...blocks];
