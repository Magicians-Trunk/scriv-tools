/** The files whose places read in two ways, which an ingest takes in once a person chose a reading. */
import * as path from 'pathe';
import type { FileReads } from '../project/file-reads.ts';
import { classifyFile, folderReading } from './classify-folder.ts';
import type { ClassifiedFile, FolderClassification, FolderReading } from './classify-folder.ts';
import { unreadLines } from './ignored-files.ts';
import type { ClassifiedSource } from './classified-source.ts';
import { readMarkdown } from './markdown-files.ts';
import type { StyleRoles } from './style-mapping.ts';
import { isOpen } from './unsure-places.ts';
import type { PlaceReading, ReadingName, UnsurePlace } from './unsure-places.ts';

/** A place that reads in two ways, for a caller that asks a person about a whole folder. */
export interface PlaceQuestion extends UnsurePlace {
  /** The path of the file that holds the place, from the folder. */
  file: string;
}

/** Gives the reading that a person picks for a place. None where the person picks none. */
export type PicksReading = (question: PlaceQuestion) => Promise<ReadingName | undefined>;

/** How an ingest asks a person about the places of a file that read in two ways. */
export interface ReadingAsking {
  /**
   * Says how a place reads. The ingest asks it only where the readings conflict. With no answer, the
   * file stays out, and the result names each such place of it.
   */
  picksReading?: PicksReading;
  /**
   * What a person can do to say how a place reads. It ends the sentence "To take the file in, …" of
   * the result.
   */
  howToPick?: (question: PlaceQuestion) => string;
}

/** What a reading makes, in words. */
export function readingWords({ reading, items, style }: PlaceReading): string {
  const title = items.at(-1)?.title;
  const words: Record<ReadingName, string> = {
    item: title ? `a new item "${title}"` : 'a new item with no title',
    text: title ? `text of the item "${title}"` : 'text of the item before it',
    list: 'a list',
    style: `paragraphs in the style "${style}"`,
  };
  return words[reading];
}

/**
 * How the compile writes both readings of a place: what each one changes of the file, or no
 * difference that a note knows. A reading that changes nothing alone keeps what the other one changes.
 */
export function writtenWords({ readings }: Pick<PlaceQuestion, 'readings'>): string {
  const changing = readings.filter(({ otherwise }) => otherwise !== undefined);
  if (changing.length === 0) {
    return 'The ingest finds no difference in what the compile writes for the two.';
  }
  return [
    ...changing.map((each) => `As ${readingWords(each)}: ${each.otherwise!.join(' ')}`),
    ...readings
      .filter(({ otherwise }) => otherwise === undefined)
      .map((each) => `As ${readingWords(each)}, that text stays as the file has it.`),
  ].join(' ');
}

/** The place and both of its readings, in words. */
export function placeWords(question: PlaceQuestion): string {
  const { file, line, words, readings } = question;
  const [one, other] = readings.map(readingWords);
  return `${file}: line ${line}, "${words}", can be ${one} or ${other}. ${writtenWords(question)}`;
}

/** Why a file stays out, by a place that no one chose a reading for. */
const openLine = (question: PlaceQuestion, how: ReadingAsking['howToPick']): string =>
  `${placeWords(question)} So the file stays out.${how ? ` To take the file in, ${how(question)}.` : ''}`;

/** Each file that stays out, in words: one that is not in UTF-8, or that has an open question. */
export const filesOut = (
  { classification, howToPick }: ClassifiedSource,
  questions: readonly PlaceQuestion[],
): string[] => [
  ...unreadLines(classification),
  ...questions.map((question) => openLine(question, howToPick)),
];

/** What the questions about the places of a folder's files come to. */
interface SettledFiles {
  /** The classification by the readings that the person picked, without each file that stays out. */
  classification: FolderClassification;
  /** Each place with no reading picked, which keeps its file out. */
  questions: PlaceQuestion[];
}

/**
 * Asks about each open place of the files that the project's compile does not write, one after
 * another, and classifies a file again after each answer, which can change its later places.
 *
 * @param source - The classification, the model that read it, and what asks the person.
 * @param from - The reads of the files, and the folder that their paths start from.
 * @param held - The files that the project's compile writes, which come in through the uncompile.
 */
export async function settledFiles(
  { classification, model, picksReading }: ClassifiedSource,
  { reads, root }: { reads: FileReads; root: string },
  held: ReadonlySet<string>,
  roles: StyleRoles,
): Promise<SettledFiles> {
  const files: ClassifiedFile[] = [];
  const questions: PlaceQuestion[] = [];
  const out: string[] = [];
  let reading: FolderReading | undefined;
  for (const each of classification.files) {
    let now = each;
    let open = held.has(each.file) ? undefined : now.unsure?.find(isOpen);
    while (open !== undefined) {
      const picked = await picksReading?.({ ...open, file: each.file });
      if (picked === undefined) {
        break;
      }
      const chosen = now.unsure!.filter(({ isAnswered }) => isAnswered);
      const answers = new Map([
        ...chosen.map(({ id, taken }) => [id, taken] as const),
        [open.id, picked] as const,
      ]);
      reading ??= (await folderReading(model, roles)).reading;
      const text = await readMarkdown(reads, path.join(root, each.file));
      const { landsAt, notes } = each;
      now = classifyFile(reading, each.file, text, {
        answers,
        landsAt,
        notesApart: notes !== undefined,
      });
      open = now.unsure?.find(isOpen);
    }
    if (open === undefined) {
      files.push(now);
    } else {
      out.push(each.file);
      const left = now.unsure!.filter(isOpen);
      questions.push(...left.map((place) => ({ ...place, file: each.file })));
    }
  }
  const unread = [
    ...(classification.unread ?? []),
    ...out.map((file) => ({ file, why: 'a place in it reads in two ways' })),
  ];
  return {
    classification: { ...classification, files, ...(unread.length === 0 ? {} : { unread }) },
    questions,
  };
}
