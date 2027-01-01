/** How a command takes the person's fix of each choice: by `--fix`, or by a question in a terminal. */
import { UsageError } from '@magicians/command-line/errors';
import { askedChoice } from '@magicians/command-line/questions';
import type { Answers, Asking } from '@magicians/command-line/questions';
import { listed } from '../compile/copy-choice.ts';
import type { ChangeFix, FixChoice } from '../compile/fix-choice.ts';
import { ruledOutText, pickedFixes } from '../compile/fix-picks.ts';
import type { FixPickError, FixPickProblem, FixPicks } from '../compile/fix-picks.ts';
import { repeatedInput, repeatedOption, valuesOf } from './input-command.ts';

/** The option that picks a fix. */
const OPTION = 'fix';

/** The argument of the option. */
export const fixArgs = {
  [OPTION]: repeatedOption({
    type: 'string',
    valueHint: 'ID,...',
    description:
      'The fixes to make of the changes that wait for one, each by its ID, with a comma between two of them. The command names each such change and the ID of each of its fixes. An ID holds for one fix of one change in one file. It stops when the text that the fix acts on changes, in the project or in the file. The option can come more than once.',
  }),
} as const;

/** The input of the option: each of its values. */
export const fixInput = { [OPTION]: repeatedInput.transform(valuesOf) } as const;

/** The input of a command that asks. A dry run changes nothing, so it asks nothing. */
export interface FixAsking extends Pick<Asking, 'no-input'> {
  'dry-run'?: boolean | undefined;
}

/** Whether the command asks its questions. */
export const isAsking = (input: FixAsking): boolean =>
  input['no-input'] !== true &&
  input['dry-run'] !== true &&
  process.stdin.isTTY &&
  process.stderr.isTTY;

/** Asks the person for a fix of a choice. None where the last answer leaves the change. */
export async function askedFix(
  { question, fixes, leave }: FixChoice,
  input: FixAsking,
  answers: Answers,
): Promise<ChangeFix | undefined> {
  const [first, second, ...others] = [...fixes.map(({ words }) => words), leave];
  const quiet = { 'no-input': input['no-input'] === true || input['dry-run'] === true };
  return fixes[await askedChoice(question, [first, second!, ...others], quiet, answers)];
}

/** What stops the fixes of a command line, in the words of its option. */
function fixUsage(problem: FixPickProblem): string {
  switch (problem.kind) {
    case 'two-fixes':
      return `--${OPTION} gives one change more than one fix: ${listed(
        problem.fixes.map(({ id }) => id),
        'and',
      )}. Give it one. The change: ${problem.question}`;
    case 'ruled-out':
      return ruledOutText(problem);
    case 'unknown':
      return `No change of the files has the fix ${listed(problem.ids, 'or')}. The change is gone, or its file or the project's text differs now. Run the command with --dry-run and no --${OPTION}. It names each change that waits for a fix, with the ID of each fix.`;
    default:
      return `--${OPTION} says of both ${problem.files.join(' and ')} that it is ${problem.went}. Each file that went is one new file at most.`;
  }
}

/** The usage error of fixes that can't all be made. */
export const fixError = ({ problem }: FixPickError): UsageError =>
  new UsageError(fixUsage(problem), [OPTION]);

/**
 * The fixes of a command line, and of the person in a terminal for each choice that it names none of.
 *
 * @param given - Each value of the option.
 * @param input - The command's input, with its `--no-input` and its `--dry-run`.
 * @param answers - The answers of the command run, which all its questions read.
 */
export function givenFixes(given: readonly string[], input: FixAsking, answers: Answers): FixPicks {
  const ids = new Set(
    given
      .flatMap((each) => each.split(','))
      .map((id) => id.trim())
      .filter((id) => id !== ''),
  );
  if (given.length > 0 && ids.size === 0) {
    throw new UsageError(
      `--${OPTION} has no value. Give it the ID of a fix. Run the command with --dry-run and no --${OPTION} to see each ID.`,
      [OPTION],
    );
  }
  return pickedFixes(ids, (choice) => askedFix(choice, input, answers));
}

/** The lines that name each choice that waits, and each of its fixes by its ID. */
export const choiceLines = (open: readonly FixChoice[]): string[] =>
  open.flatMap(({ question, fixes }) => [
    question,
    ...fixes.map(({ id, words }) => `  --${OPTION} ${id}: ${words}`),
  ]);
