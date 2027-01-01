/** The numbered lists of a compiled file that a project holds as one, and what each is numbered. */
import { parsedTree } from '../markdown/markdown-tree.ts';
import type { BlockPlace } from './compiled-changes.ts';
import { textIn } from './uncompile-links.ts';

/** The number that a list item starts with in the file. */
const NUMBER = /^\d+/;

/** Whether two places share text. */
export const overlap = (one: BlockPlace, other: BlockPlace): boolean =>
  one.start < other.end && other.start < one.end;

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
export function joinedNumbers(markdown: string): JoinedList[] {
  return parsedTree(markdown).children.flatMap((block): JoinedList[] => {
    const { start, end } = block.position!;
    if (block.type !== 'list' || !block.ordered) {
      return [];
    }
    const numbers = block.children.map(({ position }) =>
      Number(NUMBER.exec(markdown.slice(position!.start.offset))![0]),
    );
    const lines = block.children.flatMap((item, at) =>
      numbers[at] === 1 && at > 0 && numbers[at - 1]! > 1
        ? [
            `Markdown reads two numbered lists side by side as one, so "${item.children.slice(0, 1).map(textIn).join('')}" is number ${at + 1} in the project, and the items after it follow on. To keep two lists, put a paragraph between them.`,
          ]
        : [],
    );
    return lines.length === 0 ? [] : [{ start: start.offset!, end: end.offset!, lines }];
  });
}
