/**
 * The check that each item has the words of its own lines of a changed file once the changes are in. The
 * counts of a whole file can't tell that, as words can go out of one item and into another.
 */
import { alignedFile, placesIn } from './file-sections.ts';
import { HASHES, linesIn, placedLines } from './placed-lines.ts';
import type { PlacedLine } from './placed-lines.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { ScrivenerModel } from '../project/model.ts';
import type { ChangeSet } from './change-set.ts';
import { ownerOf } from './compiled-changes.ts';
import type { NoMapBack } from './no-map-back.ts';
import { itemKey } from './other-halves.ts';
import { withSet } from './with-set.ts';
import { count, otherwise } from './word-counts.ts';
import type { WordCounts } from './word-counts.ts';

/** How many more of each word a text has than the compile, in the lines of each item, by its binder ID. */
type ItemWords = Map<string | undefined, WordCounts>;

/** The number of a list item, and the name of a footnote, which the compile writes by its own count. */
const COUNTED = /^[>\s]*\d+[.)](?=\s)|\[\^[^\]]*\]/g;

/** What a link's words stand beside: its address, with its title. */
const ADDRESS = /(?<=\])\((?:<[^>]*>|[^()\s]|\([^()\s]*\))*(?:\s+(?:"[^"]*"|'[^']*'))?\)/g;

/** The label of a heading that repeats another, which the compile writes by its own count. */
const LABEL = /(?<=^#.*)\s\[[^\]]*\]$/;

/** What a fence of code has after its marks, which names the language. */
const LANGUAGE = /(?<=^[>\s]*(?:`{3,}|~{3,})).*/;

/** The start of a footnote's definition. */
const DEFINITION = /^\[\^[^\]]+\]:/;

/** The words of a line that a person reads, which no setting of the compile gives. */
const readWords = (line: string): string =>
  line.replace(LANGUAGE, '').replace(LABEL, '').replaceAll(ADDRESS, '').replaceAll(COUNTED, ' ');

/** A line with its item, in a text. */
type ItemLine = Pick<PlacedLine, 'words' | 'item' | 'start' | 'end'>;

/** What stands between a footnote's definition and text that is not of it. */
const BELOW_NOTE = /\n\s*\n$/;

/** The lines of a text without the definitions of its footnotes, which stand apart from their items. */
function withoutNotes(lines: readonly ItemLine[], text: string): ItemLine[] {
  let isNote = false;
  return lines.filter(({ words, start }, at) => {
    const isApart = BELOW_NOTE.test(text.slice(lines[at - 1]?.end ?? 0, start));
    isNote = DEFINITION.test(words) || (isNote && !isApart);
    return !isNote;
  });
}

/** Counts the words of a text's lines in each item, less those of the compile. */
function wordsIn(
  was: BoundText,
  lines: readonly ItemLine[],
  text: string,
  compiled: readonly ItemLine[] = placedLines(was),
): ItemWords {
  const byItem: ItemWords = new Map();
  const add = ({ item, words }: ItemLine, by: 1 | -1) => {
    const counts: WordCounts = byItem.get(item) ?? new Map();
    count(counts, readWords(words), by);
    byItem.set(item, counts);
  };
  withoutNotes(compiled, was.text).forEach((line) => add(line, -1));
  withoutNotes(lines, text).forEach((line) => add(line, 1));
  return byItem;
}

/**
 * The words that a file changed in the lines of each item, by each way to read the file. A new heading
 * in an item is text of the item, or starts a new document. A line in the place of a heading is text of
 * the item above it, or of the heading's own.
 */
function waysToRead(compile: BoundText, text: string): ItemWords[] {
  const aligned = alignedFile(compile, text);
  const { now, steps } = aligned;
  const places = placesIn(aligned);
  const came = new Set(steps.flatMap((step) => (step.kind === 'came' ? [step.now] : [])));
  let parted: number | undefined;
  const aboveHeadings = places.map((place, at) => {
    parted = came.has(at) && HASHES.test(now[at]!.words) ? place?.section : parted;
    return place?.section === parted ? undefined : place;
  });
  return [places, aboveHeadings, placesIn(aligned, true)].map((each) =>
    wordsIn(
      compile,
      now.map((line, at) => ({ ...line, item: each[at]?.item })),
      text,
      aligned.was,
    ),
  );
}

/** What the project has of a file, before and after the changes that come in. */
export interface FileAfter {
  /** The path of the file now, as the change set names it. */
  file: string;
  /** The compile that the file was written from. */
  was: BoundText;
  /** The file now, as it was read beside that compile. */
  text: string;
  /** The project's compile before the changes, and after them. */
  before: BoundText;
  after: BoundText;
}

/** The quotes that a line is in. */
const QUOTES = /^[>\s]+/;

/**
 * The words of a compile, by item, less those of another one.
 *
 * @param text - The file. A format gets the style of a new language once the changes are in, so the
 *   compile writes what the fence says as a line of text until then.
 */
function wordsBetween(before: BoundText, after: BoundText, text: string): ItemWords {
  const fences = new Set(
    linesIn(text).flatMap(({ words }) => LANGUAGE.exec(words)?.[0].trim() || []),
  );
  const isFence = ({ words }: PlacedLine) => fences.has(words.replace(QUOTES, ''));
  return wordsIn(
    before,
    placedLines(after).filter((line) => !isFence(line)),
    after.text,
  );
}

/** The words of an item that some changes give, or none. */
const wordsOfItem = (words: ItemWords, item: string): WordCounts => words.get(item) ?? new Map();

/**
 * The items that would have other words than the file has in their lines, each with those words: words of
 * another item's lines, or, where each change to the item comes in, not all of its own.
 *
 * @param each - The file, with the compiles of the project.
 * @param changed - The items that the changes give other text.
 * @param whole - Those of them with no change that stays out, and no text that the project changed.
 */
function astrayWords(
  { was, text, before, after }: FileAfter,
  changed: ReadonlySet<string>,
  whole: ReadonlySet<string>,
): Map<string, string[]> {
  const ways = waysToRead(was, text);
  const made = wordsBetween(before, after, text);
  const astray = new Map<string, string[]>();
  for (const item of changed) {
    const words = wordsOfItem(made, item);
    const wrong = ways.map((way) => {
      const own = wordsOfItem(way, item);
      return [...otherwise(words, own), ...(whole.has(item) ? otherwise(own, words) : [])];
    });
    if (wrong.every(({ length }) => length > 0)) {
      astray.set(item, [...new Set(wrong[0])]);
    }
  }
  return astray;
}

/** The items whose text a change set gives, and those of them that none of its refused changes is of. */
function itemsGiven({ files, items }: ChangeSet, file: string) {
  const given = items.filter((back) => back.file === file && back.text !== undefined);
  const changes = files.filter((each) => each.file === file).flatMap((each) => each.changes);
  const waits = new Set(
    changes.flatMap(({ part, noMapBack, document, section }) =>
      noMapBack === undefined && document === undefined && section === undefined
        ? []
        : [ownerOf(part)],
    ),
  );
  const ids = given.map(({ item }) => item);
  return { changed: new Set(ids), whole: new Set(ids.filter((id) => !waits.has(id))) };
}

/**
 * The parts of a change set to hold out of the project, since an item would have other words than the
 * file has in its lines, each with why.
 *
 * @param set - The change set.
 * @param project - The project now.
 * @param committed - The project that the files were written from.
 * @param files - Gives each file with the compiles of the project, where a model has the changes.
 */
export async function astrayParts(
  set: ChangeSet,
  project: ScrivenerModel,
  committed: ScrivenerModel,
  files: (after: ScrivenerModel) => Promise<FileAfter[]>,
): Promise<Map<string, NoMapBack[]>> {
  const held = new Map<string, NoMapBack[]>();
  // A change set goes into no project that lacks a Trash folder, which Scrivener makes in each.
  const hasTrash = project.project.binder.some(({ type }) => type === 'TrashFolder');
  if (!hasTrash || set.items.every(({ text }) => text === undefined)) {
    return held;
  }
  for (const each of await files(withSet(project, set, committed.project))) {
    const { changed, whole } = itemsGiven(set, each.file);
    const ahead = wordsBetween(each.was, each.before, each.text);
    const isAhead = (item: string) => [...wordsOfItem(ahead, item).values()].some((by) => by !== 0);
    const own = new Set([...whole].filter((item) => !isAhead(item)));
    for (const [item, words] of astrayWords(each, changed, own)) {
      held.set(itemKey('text', item), [{ reason: 'words-astray', words }]);
    }
  }
  return held;
}
