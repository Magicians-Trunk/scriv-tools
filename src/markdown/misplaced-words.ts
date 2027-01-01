/**
 * The check that each word that an ingest changes goes to the item that holds its line of the file. The
 * counts of a whole file can't tell that, as words can go out of one item and into another.
 */
import { alignedFile, placesIn } from '../compile/file-sections.ts';
import type { AlignedFile } from '../compile/file-sections.ts';
import { HASHES, placedLines } from '../compile/placed-lines.ts';
import type { PlacedLine } from '../compile/placed-lines.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { count, otherwise } from './word-counts.ts';
import type { WordCounts } from './word-counts.ts';

/** How many more of each word a text has than the compile, in the lines of each item, by its binder ID. */
type ItemWords = Map<string | undefined, WordCounts>;

/** The number of a list item, and the name of a footnote, which the compile writes by its own count. */
const COUNTED = /^[>\s]*\d+[.)](?=\s)|\[\^[^\]]*\]/g;

/** Counts the words of a text's lines in each item, less those of the compile. */
function wordsIn(
  was: readonly PlacedLine[],
  now: readonly { item: string | undefined; words: string }[],
): ItemWords {
  const byItem: ItemWords = new Map();
  const add = (item: string | undefined, words: string, by: 1 | -1) => {
    const counts: WordCounts = byItem.get(item) ?? new Map();
    count(counts, words.replaceAll(COUNTED, ' '), by);
    byItem.set(item, counts);
  };
  was.forEach(({ item, words }) => add(item, words, -1));
  now.forEach(({ item, words }) => add(item, words, 1));
  return byItem;
}

/**
 * The words that a file changed in the lines of each item, by each way to read the file. A new heading
 * in an item is text of the item, or starts a new document. A line in the place of a heading is text of
 * the item above it, or of the heading's own.
 */
function waysToRead(aligned: AlignedFile): ItemWords[] {
  const { was, now, steps } = aligned;
  const places = placesIn(aligned);
  const came = new Set(steps.flatMap((step) => (step.kind === 'came' ? [step.now] : [])));
  let parted: number | undefined;
  const aboveHeadings = places.map((place, at) => {
    parted = came.has(at) && HASHES.test(now[at]!.words) ? place?.section : parted;
    return place?.section === parted ? undefined : place;
  });
  return [places, aboveHeadings, placesIn(aligned, true)].map((each) =>
    wordsIn(
      was,
      now.map(({ words }, at) => ({ item: each[at]?.item, words })),
    ),
  );
}

/**
 * The words that the project would change in an item otherwise than the file does.
 *
 * @param was - The file's compile, as the ingest read it.
 * @param text - The file, as it was read beside that compile.
 * @param again - The file's compile with the changes in the project.
 */
export function misplacedWords(was: BoundText, text: string, again: BoundText): string[] {
  const aligned = alignedFile(was, text);
  const ways = waysToRead(aligned);
  const items = new Set(aligned.was.map(({ item }) => item));
  const made = wordsIn(aligned.was, placedLines(again));
  const wrong = [...made].flatMap(([item, words]) => {
    const each = ways.map((way) => otherwise(words, way.get(item) ?? new Map()));
    return item !== undefined && items.has(item) && each.every(({ length }) => length > 0)
      ? each[0]!
      : [];
  });
  return [...new Set(wrong)];
}
