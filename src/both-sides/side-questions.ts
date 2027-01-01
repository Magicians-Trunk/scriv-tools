/** The places of a page that the project and its file both changed, for a person to choose a text. */
import type { UpdatedFile } from '../compile/updated-files.ts';
import type { SideTaken } from './taken-sides.ts';

/** The answer that names no place, and so is for each place with no answer of its own. */
export const EVERY_PLACE = 'all';

/** A place that the project and the file have in two ways, where only a person can say which one stays. */
export interface SideQuestion {
  /** Names the place for an answer. It stays the same while both texts do. */
  id: string;
  /** The path of the file, from the folder. */
  file: string;
  /** The item of the project that holds the place, where one does. */
  item: {
    /** The item's binder ID. */
    id: string;
    /** The item's title, as the binder shows it. An item with none has a title from its synopsis or text. */
    title: string;
  };
  /**
   * Why it is a question. `both` sides changed there. With `unknown`, no record proves what the text was
   * before. With `written`, the file changed, and something wrote the item too.
   */
  cause: 'both' | 'unknown' | 'written';
  /** The text that the project has there, as its compile writes it. Empty where it has none. */
  project: string;
  /** The text that the file has there. Empty where it has none. */
  inFile: string;
  /** The answers that fit the place. */
  sides: SideTaken[];
  /** The side that the person chose, once they did. */
  taken?: SideTaken;
}

/** The answers of a person: a side for each place, by its ID, or for `EVERY_PLACE`. */
export type SideAnswers = ReadonlyMap<string, SideTaken>;

/** Gives the side that a person picks for a place. None where the person picks none. */
export type PicksSide = (question: SideQuestion) => Promise<SideTaken | undefined>;

/** The answer to a place: its own, or else the one for every place, where it fits. */
export function answerTo(
  { id, sides }: Pick<SideQuestion, 'id' | 'sides'>,
  answers: SideAnswers,
): SideTaken | undefined {
  const given = answers.get(id) ?? answers.get(EVERY_PLACE);
  return sides.find((side) => side === given);
}

/** The page of a place: its item, with the file that holds it. */
const pageWords = ({ file, item }: SideQuestion) => `${file}: "${item.title}" [${item.id}]`;

/** Why a place is a question, in words. */
const CAUSES: Record<SideQuestion['cause'], string> = {
  both: 'the project and the file differ, and neither has the text as it was when the file last came in or went out, so nothing says which of them changed last.',
  unknown:
    'the project and the file differ, and nothing says which of them changed, since no record proves what text they had before.',
  written:
    'the file has another text than when it last came in or went out. Something wrote the item since then too, so nothing says whether the project has the text on purpose.',
};

/** A side's text, in words. */
const said = (side: string, text: string) =>
  text === '' ? `The ${side} has no text there.` : `The ${side} has: ${JSON.stringify(text)}.`;

/** The place with both of its texts, in words. */
export const sideWords = (question: SideQuestion): string =>
  `${pageWords(question)}: ${CAUSES[question.cause]} ${said('project', question.project)} ${said('file', question.inFile)}`;

/**
 * What the result says of a place that nobody chose a side for.
 *
 * @param how - What a person can do to choose. It ends the sentence "To choose, …".
 */
export const openSideLine = (question: SideQuestion, how: string): string =>
  `${sideWords(question)} So the project keeps its text there. To choose, ${how}.`;

/** What the result says of a file that lacks a change of the project, which is no failure. */
export const behindLine = (file: string): string =>
  `${file}: the project has changes since this file last came in or went out, and keeps them. The next compile writes them to the file.`;

/** What the result says of an item that takes a change of a file, and that something wrote since. */
export const writtenLine = ({ file, item }: Pick<SideQuestion, 'file' | 'item'>): string =>
  `${file}: "${item.title}" [${item.id}] takes a change of the file, and something wrote the item since the file last came in or went out. A snapshot keeps the text that the item had.`;

/** What the result says of an item whose text the ingest replaces as a whole. */
export const replacedLine = ({ file, item }: Pick<SideQuestion, 'file' | 'item'>): string =>
  `${file}: "${item.title}" [${item.id}] takes the text of the file in the place of its own. A snapshot keeps the text that the item had.`;

/**
 * Says of each file with a place that nobody chose a side for that it did not come in whole, so that no
 * compile replaces the text that the file has there.
 *
 * @param updated - The files that changed items.
 */
export function withoutOpenSides<T extends Pick<UpdatedFile, 'file' | 'isWhole'>>(
  questions: readonly SideQuestion[],
  updated: readonly T[],
): T[] {
  const open = new Set(questions.flatMap(({ file, taken }) => (taken === undefined ? [file] : [])));
  return updated.map((each) => ({ ...each, isWhole: each.isWhole && !open.has(each.file) }));
}
