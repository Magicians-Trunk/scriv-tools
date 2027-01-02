/** The numbered lists of a compiled file that a project holds as one, and what each is numbered. */
import type { RootContent } from 'mdast';
import { parsedTree } from '../markdown/markdown-tree.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { withListsParted } from './list-sections.ts';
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

/** A numbered list as Markdown reads it, with the words and the number of each item. */
interface NumberedList extends BlockPlace {
  items: string[];
  numbers: number[];
  restarts: Restart[];
}

/** The numbered lists among some blocks of Markdown, without those inside another block. */
const listsAmong = (markdown: string, blocks: readonly RootContent[]): NumberedList[] =>
  blocks.flatMap((block): NumberedList[] => {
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
    return [{ start: start.offset!, end: end.offset!, items, numbers, restarts }];
  });

/**
 * The numbered lists at the top level of some Markdown. `starts` are the places where a layout writes the
 * number of a section, which is in no list of a person.
 */
const numberedLists = (markdown: string, starts: ReadonlySet<number> = new Set()): NumberedList[] =>
  listsAmong(markdown, withListsParted(parsedTree(markdown).children, markdown, starts));

/** Some blocks, with the blocks of each list and each quote among them. */
const blocksWithin = (blocks: readonly RootContent[]): RootContent[] =>
  blocks.flatMap((block) => [
    block,
    ...(block.type === 'list' || block.type === 'blockquote' || block.type === 'listItem'
      ? blocksWithin(block.children)
      : []),
  ]);

/** The numbered lists of some Markdown, also those in a list and in a quote. */
const listsIn = (markdown: string): NumberedList[] =>
  listsAmong(markdown, blocksWithin(parsedTree(markdown).children));

/**
 * What to say of each item of a numbered list that the compile gives another number than the file does.
 * A list that starts from another number, or that starts again, has a line of its own where it comes
 * in. So has none whose items all have one number, which Markdown counts up.
 *
 * @param markdown - The file.
 * @param compiled - The file as the compile writes it, with the changes that come in.
 */
export function otherNumbers(markdown: string, compiled: string): string[] {
  const written = listsIn(compiled);
  return listsIn(markdown).flatMap(({ items, numbers, restarts }) => {
    const at = written.findIndex(
      (list) =>
        list.items.length === items.length && list.items.every((each, nth) => each === items[nth]),
    );
    const [list] = at < 0 ? [] : written.splice(at, 1);
    const isCounted = numbers.length > 1 && numbers.every((number) => number === numbers[0]);
    return list === undefined || isCounted || restarts.length > 0 || list.numbers[0] !== numbers[0]
      ? []
      : items.flatMap((words, nth) =>
          numbers[nth] === list.numbers[nth]
            ? []
            : [
                `The compile writes the number ${list.numbers[nth]} for "${words}", which the file numbers ${numbers[nth]}.`,
              ],
        );
  });
}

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
 * @param starts - Where a layout writes the number of a section, as `startsInFile` gives it.
 * @returns Each such list, with its place in the Markdown, and what to say of it.
 */
export const joinedNumbers = (markdown: string, starts?: ReadonlySet<number>): JoinedList[] =>
  numberedLists(markdown, starts).flatMap(({ start, end, restarts }) =>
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
    .filter(({ words, number }) =>
      lists.some(({ items, numbers }) => items[number - 1] === words && numbers[number - 1] !== 1),
    )
    .map(restartLine);
}
