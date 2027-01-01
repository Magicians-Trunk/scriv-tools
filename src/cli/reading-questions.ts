/** The questions that `item ingest` asks of a place that reads in two ways, and `--reading`. */
import { UsageError } from '@magicians/command-line/errors';
import { askedChoice } from '@magicians/command-line/questions';
import type { Answers, Asking } from '@magicians/command-line/questions';
import type { FolderClassification } from '../markdown/classify-folder.ts';
import { placeWords, readingWords } from '../markdown/unsure-files.ts';
import type { PlaceQuestion } from '../markdown/unsure-files.ts';
import type { ReadingAnswers, ReadingName } from '../markdown/unsure-places.ts';
import { repeatedInput, repeatedOption, valuesOf } from './input-command.ts';
import { askedAgain } from './link-questions.ts';

/** The option that says how places read. */
const OPTION = 'reading';

/** The argument of the option. */
export const readingArgs = {
  [OPTION]: repeatedOption({
    type: 'string',
    valueHint: 'ID=reading,...',
    description:
      'How each place that reads in two ways reads, with a comma between two of them, such as 3f2a9c81d0=item. The command names each such place, with its ID and its readings. The readings are item, text, list and style. An ID holds while the file, the rules, and the style and the replacements that the place reads by stay as they are. The option can come more than once.',
  }),
} as const;

/** The input of the option: each of its values. */
export const readingInput = { [OPTION]: repeatedInput.transform(valuesOf) } as const;

/** Each reading by its name, to check what a person types. */
const READINGS: Record<ReadingName, ReadingName> = {
  item: 'item',
  text: 'text',
  list: 'list',
  style: 'style',
};

/** Whether a word names a reading. */
const isReading = (word: string): word is ReadingName => Object.hasOwn(READINGS, word);

/** One ID of a place with its reading, as a person types it. */
function givenReading(part: string): [id: string, reading: ReadingName] {
  const [id = '', reading = '', ...rest] = part.trim().split('=');
  if (id === '' || !isReading(reading) || rest.length > 0) {
    throw new UsageError(
      `"${part}" is no reading of a place. Give the ID of the place, then = and item, text, list or style.`,
      [OPTION],
    );
  }
  return [id, reading];
}

/**
 * The readings that the command line gives, by the ID of each place.
 *
 * @param given - Each value of the option.
 * @throws {@link UsageError} Where one is no ID with a reading after it, or an ID has two readings.
 */
export function givenReadings(given: readonly string[]): ReadingAnswers {
  const readings = new Map<string, ReadingName>();
  for (const [id, reading] of given.flatMap((each) => each.split(',')).map(givenReading)) {
    const other = readings.get(id);
    if (other !== undefined && other !== reading) {
      throw new UsageError(
        `--${OPTION} gives the place ${id} two readings, ${other} and ${reading}. Give it one.`,
        [OPTION],
      );
    }
    readings.set(id, reading);
  }
  return readings;
}

/**
 * Stops the command where a reading on the command line goes to no place of the files.
 *
 * @param held - The files that the project's compile writes, whose items say how each place reads.
 * @throws {@link UsageError} Where no place has the ID, the place does not read so, or the project
 *   compiles its file.
 */
export function checkReadings(
  given: ReadingAnswers,
  { files }: FolderClassification,
  held: ReadonlySet<string>,
): void {
  const places = new Map(
    files.flatMap(({ file, unsure = [] }) => unsure.map((each) => [each.id, { file, ...each }])),
  );
  for (const [id, reading] of given) {
    const place = places.get(id);
    if (place === undefined) {
      throw new UsageError(
        `No place of the files has the ID ${id}. An ID changes with its file, and with the rules and the format that read it. Run the command with --dry-run and no --${OPTION}. It names each place whose two readings conflict, with its ID.`,
        [OPTION],
      );
    }
    if (held.has(place.file)) {
      throw new UsageError(
        `The project compiles ${place.file} already, so the items of the file decide how the place ${id} reads. Leave out --${OPTION} for it.`,
        [OPTION],
      );
    }
    const names = place.readings.map((each) => each.reading);
    if (!names.includes(reading)) {
      throw new UsageError(`The place ${id} reads as ${names.join(' or ')}, not as ${reading}.`, [
        OPTION,
      ]);
    }
  }
}

/** What a person can do to say how a place reads. With `--json`, the command asks nothing. */
export const howToPick =
  (args: { 'dry-run'?: boolean; json?: boolean }) =>
  ({ id, readings }: PlaceQuestion): string => {
    const options = readings.map(({ reading }) => `--${OPTION} ${id}=${reading}`).join(' or ');
    return args.json ? `give ${options}` : `${askedAgain(args)}, or give ${options}`;
  };

/** The reading that the person picks for a place. None leaves its file out. */
export async function picksReading(
  question: PlaceQuestion,
  input: Pick<Asking, 'no-input'>,
  answers: Answers,
): Promise<ReadingName | undefined> {
  const { readings } = question;
  const [one, other] = readings;
  const picked = await askedChoice(
    `${placeWords(question)} Which is it?`,
    [
      `It is ${readingWords(one)}.`,
      `It is ${readingWords(other)}.`,
      'Leave it. The file stays out, and the result names it.',
    ],
    input,
    answers,
  );
  return readings[picked]?.reading;
}
