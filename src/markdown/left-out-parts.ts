/**
 * The parts of a file that are the text of items that the compile leaves out: excluded ones, and
 * ones in the Trash. The project has that text, so a second ingest does not add it again.
 */
import type { Form } from './block-forms.ts';

/** An item that keeps the file's path, and that the compile leaves out. */
export interface LeftOutItem {
  id: string;
  title: string | undefined;
  /** Its paragraphs, as plain text. */
  texts: string[];
  /** Whether it is in the Trash. */
  inTrash: boolean;
}

/** An item that the compile leaves out, whose text the file holds still. */
export interface LeftOutPart {
  item: LeftOutItem;
  /** The paragraphs that the file has beside the item's, and the item does not hold as they are. */
  other: string[];
  /** The item's paragraphs that the file holds nowhere. */
  gone: string[];
}

/** Text as its words, so that spaces and line breaks make no difference. */
export const wordsOf = (text: string) => text.trim().replaceAll(/\s+/g, ' ');

/** The words of a block: the title that its layout writes, and its own text. */
const blockWords = ({ title = '', texts }: Form) => wordsOf([title, ...texts].join(' '));

/** Whether a block is a title: the one that its layout writes, or a heading in an item's text. */
const isTitled = ({ title, heading }: Form) => title !== undefined || heading;

/** Whether a block is a title with the words of the item's. */
const hasTitle = ({ title }: LeftOutItem, block: Form) =>
  title !== undefined &&
  isTitled(block) &&
  wordsOf(block.title ?? block.texts.join(' ')) === wordsOf(title);

/** The words of each paragraph of an item or a block that has any. */
export const paragraphsOf = ({ texts }: Pick<LeftOutItem, 'texts'>) =>
  texts.map(wordsOf).filter((words) => words !== '');

/** Whether each paragraph of a block with words is one of the item's. */
function hasText(item: LeftOutItem, block: Form): boolean {
  const own = new Set(paragraphsOf(item));
  const words = paragraphsOf(block);
  return words.length > 0 && words.every((each) => own.has(each));
}

/** Whether a block has the title of an item, or one of its paragraphs. */
const isPart = (item: LeftOutItem, block: Form) => hasTitle(item, block) || hasText(item, block);

/** Whether a block holds no words but the item's and the layout's. */
const isWhole = (item: LeftOutItem, block: Form) =>
  block.title === undefined
    ? block.layoutOnly || isPart(item, block)
    : hasTitle(item, block) && (block.layoutOnly || hasText(item, block));

/** Blocks of the file side by side that hold an item's text. */
interface Stretch {
  /** The places of the first block and of the one after the last. */
  start: number;
  end: number;
  /** How many of the item's paragraphs they hold, and its title. */
  held: number;
  /** Whether they hold the item's title or its first paragraph. */
  isFromStart: boolean;
}

/**
 * The blocks from one on that are the item's: to its last part before a block that is neither the
 * item's nor free, then to the next title or the next part of another left-out item.
 */
function stretchFrom(
  now: readonly Form[],
  start: number,
  item: LeftOutItem,
  others: readonly LeftOutItem[],
  isFree: (at: number) => boolean,
): Stretch {
  const edge = now.findIndex((block, at) => at > start && !isFree(at) && !isPart(item, block));
  const within = now.slice(0, edge === -1 ? now.length : edge);
  const last = within.findLastIndex((block) => isPart(item, block));
  const next = within.findIndex(
    (block, at) =>
      at > last &&
      (isTitled(block) || others.some((other) => other !== item && isPart(other, block))),
  );
  const parts = within.slice(start);
  const unheld = paragraphsOf(item);
  const [first] = unheld;
  const total = unheld.length;
  for (const words of parts.flatMap(paragraphsOf)) {
    const at = unheld.indexOf(words);
    if (at !== -1) {
      unheld.splice(at, 1);
    }
  }
  const isTitleHeld = parts.some((block) => hasTitle(item, block));
  return {
    start,
    end: next === -1 ? within.length : next,
    held: total - unheld.length + (isTitleHeld ? 1 : 0),
    isFromStart: isTitleHeld || parts.some((block) => paragraphsOf(block)[0] === first),
  };
}

/**
 * The blocks that hold an item's text: those with the most of its paragraphs, and the shortest of
 * them. None where the file has a few of its words alone, which are new text.
 */
function stretchOf(
  now: readonly Form[],
  item: LeftOutItem,
  others: readonly LeftOutItem[],
  isFree: (at: number) => boolean,
): Stretch | undefined {
  const stretches = now.flatMap((block, at) =>
    isFree(at) && isPart(item, block) ? [stretchFrom(now, at, item, others, isFree)] : [],
  );
  const most = Math.max(...stretches.map(({ held }) => held));
  const best = stretches.findLast(({ held }) => held === most);
  return best && (best.isFromStart || best.held * 2 >= paragraphsOf(item).length)
    ? best
    : undefined;
}

/**
 * The parts of a file that are the text of items that the compile leaves out.
 *
 * @param now - The blocks of the file.
 * @param same - The places of the blocks that the compiled file has too.
 * @param items - The items that keep the file's path, and that the compile leaves out.
 * @returns The blocks that are theirs, and what the result says of each item.
 */
export function leftOutParts(
  now: readonly Form[],
  same: ReadonlySet<number>,
  items: readonly LeftOutItem[],
): { dropped: Set<Form>; named: LeftOutPart[] } {
  const dropped = new Set<Form>();
  const inFile = new Set(now.flatMap(paragraphsOf));
  const isFree = (at: number) => !same.has(at) && !dropped.has(now[at]!);
  const named = items.flatMap((item) => {
    const stretch = stretchOf(now, item, items, isFree);
    if (!stretch) {
      return [];
    }
    const { start, end } = stretch;
    // What the layout writes before the item's first words goes with them.
    const before = now.findLastIndex(
      (block, at) =>
        at < start &&
        !(isFree(at) && block.layoutOnly === true && block.section === now[start]!.section),
    );
    const own = now.filter((_block, at) => at > before && at < end && isFree(at));
    own.forEach((block) => dropped.add(block));
    return [
      {
        item,
        other: own.filter((block) => !isWhole(item, block)).map(blockWords),
        gone: paragraphsOf(item).filter((words) => !inFile.has(words)),
      },
    ];
  });
  return { dropped, named };
}
