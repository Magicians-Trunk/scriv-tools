/** The numbered lists of a compiled file that a project holds as one, and what each is numbered. */
import { parsedTree } from '../markdown/markdown-tree.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { textIn } from './uncompile-links.ts';

/** The number that a list item starts with in the file. */
const NUMBER = /^\d+/;

/** Whether two places share text. */
export const overlap = (one: BlockPlace, other: BlockPlace): boolean =>
  one.start < other.end && other.start < one.end;

/** An item of a numbered list that the file numbers 1, after an item with a higher number. */
interface Restart {
  /** Its words. */
  words: string;
  /** Its number in the project, which counts on from the item before it. */
  number: number;
}

/** A numbered list as Markdown reads it, with the words of each item. */
interface NumberedList extends BlockPlace {
  items: string[];
  restarts: Restart[];
}

/** The numbered lists at the top level of some Markdown. */
const numberedLists = (markdown: string): NumberedList[] =>
  parsedTree(markdown).children.flatMap((block): NumberedList[] => {
    const { start, end } = block.position!;
    if (block.type !== 'list' || !block.ordered) {
      return [];
    }
    const numbers = block.children.map(({ position }) =>
      Number(NUMBER.exec(markdown.slice(position!.start.offset))![0]),
    );
    const items = block.children.map(({ children }) => children.slice(0, 1).map(textIn).join(''));
    const restarts = items.flatMap((words, at) =>
      numbers[at] === 1 && at > 0 && numbers[at - 1]! > 1 ? [{ words, number: at + 1 }] : [],
    );
    return [{ start: start.offset!, end: end.offset!, items, restarts }];
  });

/** What to say of an item that starts a second list in the file, and goes on with the first in the project. */
const restartLine = ({ words, number }: Restart) =>
  `Markdown reads two numbered lists side by side as one, so "${words}" is number ${number} in the project, and the items after it follow on. To keep two lists, put a paragraph between them.`;

/** A list of a file that Markdown reads as one with the list before it. */
interface JoinedList extends BlockPlace {
  /** What to say of it, in words. */
  lines: string[];
}

/**
 * What to say of each numbered list that Markdown reads as the end of the one before it, since no
 * paragraph stands between them. The project holds the two as one list, whose numbers run on.
 *
 * @param markdown - The Markdown now.
 * @returns Each such list, with its place in the Markdown, and what to say of it.
 */
export const joinedNumbers = (markdown: string): JoinedList[] =>
  numberedLists(markdown).flatMap(({ start, end, restarts }) =>
    restarts.length === 0 ? [] : [{ start, end, lines: restarts.map(restartLine) }],
  );

/**
 * What to say of each item that starts a second list in a file, where a change brings it in with the
 * number that the compile writes.
 *
 * @param markdown - The file.
 * @param taken - The file with the numbers of the compile, as its changes come in.
 * @param changes - Where the changes that come in stand in `taken`.
 */
export function renumberedItems(
  markdown: string,
  taken: string,
  changes: readonly BlockPlace[],
): string[] {
  const lists = numberedLists(taken).filter((list) => changes.some((each) => overlap(each, list)));
  return numberedLists(markdown)
    .flatMap(({ restarts }) => restarts)
    .filter(({ words, number }) => lists.some(({ items }) => items[number - 1] === words))
    .map(restartLine);
}
