/**
 * The whitespace that ends a text of a file, where the compile cuts it: the project keeps it, and
 * the file compiles without it.
 */
import type { TextBlock } from './markdown-tree.ts';

/** The text of a block, up to its end. None for a cell of a table, whose end the compile keeps. */
const textOf = ({ shape, atoms }: TextBlock) =>
  shape.kind === 'cell' ? undefined : atoms.map(({ value }) => value).join('');

/** The last line of some texts, with no whitespace at its end. */
const lastLine = (texts: readonly string[]) => texts.join('\n').trimEnd().split('\n').at(-1)!;

/** Whether some texts end in one line break and no other whitespace, as an empty paragraph after a text. */
function endsInOneBreak(texts: readonly (string | undefined)[]): boolean {
  const before = texts.slice(0, -1).at(-1);
  return texts.at(-1) === '' && !!before && before === before.trimEnd();
}

/**
 * What the compile cuts off the texts of a file, in words: one line for each item whose text ends in
 * whitespace.
 *
 * @param file - The file's path, as the lines name it.
 * @param groups - The items of the file, with the blocks of each.
 * @param endsFile - Whether the compile ends a file in one line break where the project holds none.
 */
export const cutEnds = (
  file: string,
  groups: readonly { blocks: TextBlock[] }[],
  endsFile: boolean,
): string[] =>
  groups.flatMap(({ blocks }, at) => {
    const texts = blocks.map(textOf);
    if (endsFile && at === groups.length - 1 && endsInOneBreak(texts)) {
      return [];
    }
    const last = texts.at(-1);
    // Each empty line that ends raw markup is a paragraph with no text.
    // An item of a list with no text is its mark, which the compile keeps.
    const endsEmpty = last === '' && texts.length > 1 && blocks.at(-1)!.shape.kind !== 'list';
    if (last === undefined || (last === last.trimEnd() && !endsEmpty)) {
      return [];
    }
    const words = lastLine(texts.map((text) => text ?? ''));
    const cut =
      words === '' ? 'a text of whitespace alone' : `the whitespace after ${JSON.stringify(words)}`;
    return [
      `${file}: the compile leaves out ${cut}, since Remove trailing whitespace from documents is on.`,
    ];
  });
