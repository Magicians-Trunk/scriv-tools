/** The items that keep a file's path and that the compile leaves out: excluded ones, and ones in the Trash. */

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
  /** The item's paragraphs that the file holds nowhere in that part. */
  gone: string[];
}

/** Text as its words, so that spaces and line breaks make no difference. */
export const wordsOf = (text: string) => text.trim().replaceAll(/\s+/g, ' ');

/** The texts that hold words, each as its words. */
export const worded = (texts: readonly string[]) =>
  texts.map(wordsOf).filter((words) => words !== '');

/** The texts of one list that the other one lacks. A text that the one has twice, the other has twice too. */
function lacking(texts: readonly string[], others: readonly string[]): string[] {
  const left = [...others];
  return texts.filter((text) => {
    const at = left.indexOf(text);
    if (at >= 0) {
      left.splice(at, 1);
    }
    return at < 0;
  });
}

/**
 * What the result says of an item whose text the file holds still.
 *
 * @param item - The item.
 * @param was - The paragraphs of its part of the compile, with what its layout writes.
 * @param now - The paragraphs of its part of the file.
 */
export function leftOutPart(
  item: LeftOutItem,
  was: readonly string[],
  now: readonly string[],
): LeftOutPart {
  const title = wordsOf(item.title ?? '');
  const [before, after] = [worded(was), worded(now)];
  const own = new Set(worded(item.texts));
  return {
    item,
    // A layout that writes no title leaves a heading with the item's title to the file.
    other: lacking(after, before).filter((words) => words !== title),
    gone: lacking(before, after).filter((words) => own.has(words)),
  };
}
