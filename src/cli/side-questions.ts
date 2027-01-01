/** The question of a place that the project and a file both changed, and `--side`. */
import { UsageError } from '@magicians/command-line/errors';
import { askedChoice } from '@magicians/command-line/questions';
import type { Answers, Asking } from '@magicians/command-line/questions';
import { answerTo, EVERY_PLACE, sideWords } from '../both-sides/side-questions.ts';
import type { PicksSide, SideAnswers, SideQuestion } from '../both-sides/side-questions.ts';
import type { SideTaken } from '../both-sides/taken-sides.ts';
import { repeatedInput, repeatedOption, valuesOf } from './input-command.ts';
import { askedAgain } from './link-questions.ts';

/** The option that says whose text a place takes. */
const OPTION = 'side';

/** The argument of the option. */
export const sideArgs = {
  [OPTION]: repeatedOption({
    type: 'string',
    valueHint: 'ID=side,...',
    description: `Whose text to take at each place that the project and a file both changed, or where nothing says which of them changed. Put a comma between two of them, such as 3f2a9c81d0=file. The sides are project, file and both. The command names each such place, with its ID and both texts. An ID holds while both texts stay as they are. ${EVERY_PLACE}=file answers each place that has no answer of its own. The option can come more than once.`,
  }),
} as const;

/** The input of the option: each of its values. */
export const sideInput = { [OPTION]: repeatedInput.transform(valuesOf) } as const;

/** What each side does, as the question offers it. */
const SIDES: Record<SideTaken, string> = {
  project: "Keep the project's text.",
  file: "Take the file's text.",
  both: "Keep the project's text, with the file's after it.",
};

/** Whether a word names a side. */
const isSide = (word: string): word is SideTaken => Object.hasOwn(SIDES, word);

/** One ID of a place with its side, as a person types it. */
function givenSide(part: string): [id: string, side: SideTaken] {
  const [id = '', side = '', ...rest] = part.trim().split('=');
  if (id === '' || !isSide(side) || rest.length > 0) {
    throw new UsageError(
      `"${part}" names no side of a place. Give the ID of the place, or ${EVERY_PLACE}, then = and project, file or both.`,
      [OPTION],
    );
  }
  return [id, side];
}

/**
 * The sides that the command line gives, by the ID of each place.
 *
 * @param given - Each value of the option.
 * @throws {@link UsageError} Where one is no ID with a side after it, or an ID has two sides.
 */
export function givenSides(given: readonly string[]): SideAnswers {
  const sides = new Map<string, SideTaken>();
  for (const [id, side] of given.flatMap((each) => each.split(',')).map(givenSide)) {
    const other = sides.get(id);
    if (other !== undefined && other !== side) {
      throw new UsageError(
        `--${OPTION} gives the place ${id} two sides, ${other} and ${side}. Give it one.`,
        [OPTION],
      );
    }
    sides.set(id, side);
  }
  return sides;
}

/**
 * Stops the command where a side on the command line goes to no place, or does not fit its place.
 *
 * @throws {@link UsageError} Which names the ID.
 */
export function checkSides(given: SideAnswers, questions: readonly SideQuestion[]): void {
  const places = new Map(questions.map((question) => [question.id, question]));
  for (const [id, side] of given) {
    const place = places.get(id);
    if (id !== EVERY_PLACE && place === undefined) {
      throw new UsageError(
        `No place that both sides changed has the ID ${id}. An ID changes with the text of either side. Run the command with --dry-run and no --${OPTION}. It names each such place, with its ID.`,
        [OPTION],
      );
    }
    if (place !== undefined && answerTo(place, given) === undefined) {
      throw new UsageError(`The place ${id} takes ${place.sides.join(' or ')}, not ${side}.`, [
        OPTION,
      ]);
    }
  }
}

/** What a person can do to choose a side. With `--json`, the command asks nothing. */
export const howToChoose =
  (args: { 'dry-run'?: boolean; json?: boolean }) =>
  ({ id, sides }: SideQuestion): string => {
    const options = sides.map((side) => `--${OPTION} ${id}=${side}`).join(' or ');
    return args.json ? `give ${options}` : `${askedAgain(args)}, or give ${options}`;
  };

/** The side that the person picks for a place. None keeps the project's text, and the result names it. */
export async function picksSide(
  question: SideQuestion,
  input: Pick<Asking, 'no-input'>,
  answers: Answers,
): Promise<SideTaken | undefined> {
  const [first, second, ...others] = question.sides.map((side) => SIDES[side]);
  const leave = 'Leave it. The project keeps its text, and the next run asks again.';
  const picked = await askedChoice(
    `${sideWords(question)} Which text does the page take?`,
    [first!, second!, ...others, leave],
    input,
    answers,
  );
  return question.sides[picked];
}

/** How the questions of a command go. */
interface SidesAsking extends Pick<Asking, 'no-input'> {
  side: readonly string[];
  json?: boolean | undefined;
  'dry-run'?: boolean | undefined;
}

/** The answers of the command line, and the question for each other place. A dry run asks nothing, and neither does `--json`. */
export const askingSides = (
  args: SidesAsking,
  answers: Answers,
): { answers: SideAnswers; picksSide?: PicksSide } => ({
  answers: givenSides(args.side),
  ...(args['dry-run']
    ? {}
    : {
        picksSide: (question: SideQuestion) =>
          picksSide(
            question,
            { 'no-input': args['no-input'] === true || args.json === true },
            answers,
          ),
      }),
});
