/**
 * Lists as a project holds them. A project has no block inside a list item, so a block that an item
 * holds stands between two parts of the list, as a block of its own that knows how deep it stands.
 * `splitLists` reads Markdown's lists so.
 */
import type { List, ListItem, Root, RootContent } from 'mdast';
import type { RawReason } from './raw-reasons.ts';

/** Where a block stands that a list item holds. */
export interface HeldPlace {
  /** How many list items it stands in: 1 in an item of the outer list. */
  level: number;
  /** The number of each item that it stands in, the outer one first. None where the list has bullets. */
  numbers: readonly (number | undefined)[];
  /** What a project can't hold of the words of an item, where the block is the start of that item. */
  why?: RawReason;
}

/**
 * What a project can't hold of the words of list items, by where they start: at the item's mark for its
 * first words, and at the paragraph for any other.
 */
export type LostWords = ReadonlyMap<number, RawReason>;

declare module 'mdast' {
  interface Data {
    /** Where the block stands, when a list item holds it. */
    held?: HeldPlace;
    /** Whether the list, or the item, goes on after a block that an item of it holds. */
    goesOn?: true;
  }
}

/** A block that a list item holds. */
type ItemBlock = ListItem['children'][number];

/** Where a block stands, if a list item holds it. */
export const heldPlace = ({ data }: Pick<RootContent, 'data'>): HeldPlace | undefined => data?.held;

/** Whether a node is a part of a list that goes on after a block in it. */
export const goesOn = ({
  data,
}: Pick<List | ListItem, 'data'> | Pick<RootContent, 'data'>): boolean => data?.goesOn === true;

/** The number of an item of a list, where the list numbers. */
export const numberAt = ({ ordered, start }: List, at: number): number | undefined =>
  ordered === true ? (start ?? 1) + at : undefined;

/** Where a node starts in the text. */
const startOf = ({ position }: ItemBlock | ListItem): number => position!.start.offset!;

/**
 * Why the start of an item stands apart from its list, as a mark with a block or with words that a
 * project can't hold. None where an item starts with words that it can hold.
 */
function lostStart(item: ListItem, lost: LostWords): RawReason | undefined {
  const [first] = item.children;
  if (first === undefined) {
    return undefined;
  }
  const own = lost.get(startOf(item));
  if (own !== undefined || first.type === 'paragraph') {
    return own;
  }
  // The compile writes no mark for an item with no words, so its list would stand too far in.
  return (first.type === 'list' && lostStart(first.children[0]!, lost)) || 'itemFirst';
}

/**
 * Whether a block of an item stands apart from the item's own words. A second paragraph of an outer
 * item is a line break in the item. No other block of an item has such a form.
 */
function standsApart(item: ListItem, at: number, level: number, lost: LostWords): boolean {
  const { children } = item;
  if (at === 0 || children[at]!.type === 'list') {
    return false;
  }
  return (
    level > 1 ||
    lostStart(item, lost) !== undefined ||
    children.slice(0, at + 1).some((each) => each.type !== 'paragraph' || lost.has(startOf(each)))
  );
}

/** Whether a list, or a list in it, has a block that stands apart from the words of its item. */
const isParted = ({ children }: List, lost: LostWords, level = 1): boolean =>
  children.some(
    (item) =>
      lostStart(item, lost) !== undefined ||
      item.children.some(
        (child, at) =>
          standsApart(item, at, level, lost) ||
          (child.type === 'list' && isParted(child, lost, level + 1)),
      ),
  );

/** Whether a block is an item with no words that starts with another list. */
export const startsInside = (block: RootContent): boolean =>
  block.type === 'list' && block.children[0]!.children[0]?.type === 'list';

/** Whether an item holds a list. */
const holdsList = ({ children }: ListItem): boolean => children.some(({ type }) => type === 'list');

/** A list on the way down to an item: the list, and which of its items it is. */
interface PathStep {
  list: List;
  at: number;
}

/** The number of each item on the way down to an item. */
const numbersOf = (path: readonly PathStep[]): (number | undefined)[] =>
  path.map(({ list, at }) => numberAt(list, at));

/** A list of a part that takes more items, with the list that it comes from. */
interface OpenList {
  from: List;
  list: List;
}

/** An item with each list in it, from the start of its first words to the end of its last ones. */
function itemPlaced(item: ListItem): ListItem {
  const children = item.children.map((child) =>
    child.type === 'list' ? withPlaces(child) : child,
  );
  const start = item.position?.start ?? children[0]!.position!.start;
  const end = children.at(-1)?.position!.end ?? item.position!.end;
  return { ...item, children, position: { start, end } };
}

/** A list, and each list in it, from the start of its first words to the end of its last ones. */
function withPlaces(list: List): List {
  const children = list.children.map(itemPlaced);
  const position = {
    start: children[0]!.position!.start,
    end: children.at(-1)!.position!.end,
  };
  return { ...list, children, position };
}

/** Puts a list in parts, with each block that stands apart between two of them. */
class ListParts {
  readonly nodes: RootContent[] = [];
  /** The lists that the part has open, the outer one first. None between two parts. */
  private open: OpenList[] = [];
  /** The lists of the text that have a part. */
  private readonly begun = new Set<List>();

  /** The lists that have an item with its words in a part. */
  private readonly worded = new Set<List>();
  /** What a project can't hold of the words of the items. */
  private readonly lost: LostWords;

  constructor(lost: LostWords) {
    this.lost = lost;
  }

  /** Takes the items of a list, under the items on the way down to it. */
  take(list: List, above: readonly PathStep[] = []): void {
    for (const [at, item] of list.children.entries()) {
      const path = [...above, { list, at }];
      const why = lostStart(item, this.lost);
      if (why === undefined) {
        this.takeWords(item, path);
        this.takeRest(item, path, 0);
        continue;
      }
      // An inner list goes in by the number above it, which stands in no part where no item has words.
      // Text after a list that starts an item would stand in that list, whose items go in less.
      const isBound = list.ordered === true && !this.worded.has(list) && holdsList(item);
      const taken = isBound || item.children[0]!.type === 'list' ? item.children.length : 1;
      this.addStart(path, { ...item, children: item.children.slice(0, taken) }, why);
      this.takeRest(item, path, taken);
    }
  }

  /** Takes the own words of an item that starts with some, or that holds nothing. */
  private takeWords(item: ListItem, path: readonly PathStep[]): void {
    const words = item.children.filter(
      (child, index) =>
        child.type === 'paragraph' && !standsApart(item, index, path.length, this.lost),
    );
    this.addItem(path, { ...item, children: words });
    this.worded.add(path.at(-1)!.list);
  }

  /** Takes each list and block of an item from a place on, after its words. */
  private takeRest(item: ListItem, path: readonly PathStep[], from: number): void {
    const level = path.length;
    const numbers = numbersOf(path);
    for (const [index, child] of item.children.entries()) {
      if (index < from) {
        continue;
      }
      if (child.type === 'list') {
        this.take(child, path);
      } else if (standsApart(item, index, level, this.lost)) {
        this.addBlock(child, { level, numbers });
      }
    }
  }

  /** Puts a block between two parts. */
  private addBlock(block: ItemBlock, held: HeldPlace): void {
    this.open = [];
    this.nodes.push({ ...block, data: { ...block.data, held } });
  }

  /** Puts the mark of an item and the blocks that start it between two parts, as a list of its own. */
  private addStart(path: readonly PathStep[], item: ListItem, why: RawReason): void {
    const { list, at } = path.at(-1)!;
    const above = path.slice(0, -1);
    const number = numberAt(list, at);
    const position = {
      start: item.position!.start,
      end: item.children.at(-1)!.position!.end,
    };
    this.open = [];
    this.nodes.push({
      ...list,
      ...(number === undefined ? {} : { start: number }),
      children: [{ ...item, position }],
      position,
      data: {
        ...list.data,
        held: { level: above.length, numbers: numbersOf(above), why },
      },
    });
    for (const step of path) {
      this.begun.add(step.list);
    }
  }

  /** Puts an item in the part that is open, or in a new one, under the items above it. */
  private addItem(path: readonly PathStep[], item: ListItem): void {
    const last = path.length - 1;
    const kept = this.open.findIndex(({ from }, depth) => from !== path[depth]?.list);
    const from = kept === -1 ? this.open.length : kept;
    this.open.length = from;
    for (let depth = Math.min(from, last); depth <= last; depth += 1) {
      const { list, at } = path[depth]!;
      const next =
        depth === last
          ? item
          : {
              type: 'listItem' as const,
              spread: false,
              children: [],
              data: { goesOn: true as const },
            };
      const open = this.open[depth];
      if (open === undefined) {
        this.openList(list, at, next);
      } else {
        open.list.children.push(next);
      }
    }
  }

  /** Opens a part, or a list under the last item that is open. */
  private openList(from: List, at: number, item: ListItem): void {
    const start = numberAt(from, at);
    const list: List = {
      ...from,
      ...(start === undefined ? {} : { start }),
      children: [item],
    };
    const above = this.open.at(-1);
    if (this.begun.has(from)) {
      list.data = { ...list.data, goesOn: true };
    }
    this.begun.add(from);
    if (above === undefined) {
      this.nodes.push(list);
    } else {
      above.list.children.at(-1)!.children.push(list);
    }
    this.open.push({ from, list });
  }
}

/** The parts of a list, and the blocks that its items hold between them, in the order of the text. */
function partsOf(list: List, lost: LostWords): RootContent[] {
  const parts = new ListParts(lost);
  parts.take(list);
  return parts.nodes.map((node) =>
    node.type === 'list' && heldPlace(node) === undefined ? withPlaces(node) : node,
  );
}

/**
 * A top-level node, or the parts of a list that a block in it parts. A list of one item whose words a
 * project can't hold stays whole, since no part of it stands beside another.
 */
function splitNode(node: RootContent, lost: LostWords): RootContent[] {
  if (node.type !== 'list' || !isParted(node, lost)) {
    return [node];
  }
  const parts = partsOf(node, lost);
  const why = heldPlace(parts[0]!)?.why;
  return parts.length === 1 && why !== undefined && why !== 'itemFirst' ? [node] : parts;
}

/**
 * A tree where each block that a list item holds stands between two parts of its list, and so does each
 * part of an item that a project can't hold.
 */
export const splitLists = (root: Root, lost: LostWords = new Map()): Root => ({
  ...root,
  children: root.children.flatMap((node) => splitNode(node, lost)),
});
