/** The question whether two files that are only alike are one file that moved, and its words. */
import { askedChoice } from '@magicians/command-line/questions';
import type { Answers } from '@magicians/command-line/questions';
import { listed } from '../compile/copy-choice.ts';
import { isAsking } from './fix-picks.ts';
import type { FixAsking } from './fix-picks.ts';
import type { FileMove, UnsureFile } from '../git/file-likeness.ts';

/** What the person says of a file that is alike to one that went. */
export type MoveAnswer = 'moved' | 'new' | 'unsure';

/** The answers to the question of two files that are alike, in the order of its options. */
const MOVE_ANSWERS: readonly MoveAnswer[] = ['moved', 'new', 'unsure'];

/** Whether the command asks no question. */
const quiet = (input: FixAsking) => ({
  'no-input': input['no-input'] === true || input['dry-run'] === true,
});

/** What the person does to say which file it is. */
function howToSay(input: FixAsking, hasFixes: boolean): string {
  const orFix = hasFixes ? ', or give the --fix that says it' : '';
  const options = (['--dry-run', '--no-input'] as const).filter(
    (option) => input[option === '--dry-run' ? 'dry-run' : 'no-input'] === true,
  );
  if (options.length > 0) {
    return `run the command in a terminal, without ${options.join(' and ')}${orFix}`;
  }
  return isAsking(input)
    ? `run the command again, and pick another answer${orFix}`
    : `run the command in a terminal${orFix}`;
}

/**
 * What a command says of a file that stays out, since nobody said whether it is one that went.
 * `hasFixes` tells whether the command names a fix for each answer.
 */
export const unsureLine = (
  { from, to }: UnsureFile,
  moved: string,
  input: FixAsking,
  hasFixes = false,
) =>
  `${to}: it can be ${listed(from, 'or')}, ${moved}. So the file stays out, and the items of ${listed(from, 'and')} stay as they are. To say which it is, ${howToSay(input, hasFixes)}.`;

/** Asks whether two files that only their likeness pairs are one file that moved. */
export async function askedMove(
  { from, to }: FileMove,
  input: FixAsking,
  answers: Answers,
): Promise<MoveAnswer> {
  const picked = await askedChoice(
    `${from} went from the folder, and ${to} came with other text. The two are alike by the settings of moved files. Is ${to} the file ${from}, which moved?`,
    [
      'Yes, it is one file that moved. Its items take the new path and the new text.',
      `No, it is a new file. It makes new items, and the items of ${from} stay.`,
      'Leave it, and change neither.',
    ],
    quiet(input),
    answers,
  );
  return MOVE_ANSWERS[picked]!;
}
