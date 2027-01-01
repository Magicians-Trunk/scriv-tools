/** The choice of a comment whose words are not where they were, and whose place is not sure. */
import { NO_PLACE } from '../markdown/followed-links.ts';
import type { UnsureComment } from './comment-changes.ts';
import { noteKind } from './reason-text.ts';
import { choiceOf } from './fix-choice.ts';
import type { FixChoice, NewFix } from './fix-choice.ts';

/**
 * Which words a comment goes on, or whether it goes out.
 *
 * @param output - The path that the compile writes to.
 * @param unsure - The comment, with each place.
 */
export function commentPlaceChoice(output: string, unsure: UnsureComment): FixChoice {
  const { file, item, id, nth, text, words, places, isWhole } = unsure;
  const kind = noteKind(unsure);
  const answer = (place: string): NewFix['answer'] => ({
    says: 'comment-place',
    comment: { item, id, nth, place },
  });
  return choiceOf(
    output,
    {
      file,
      question: `${file}: the words "${words}" of the ${kind} "${text}" are not where they were, and the files do not show where the ${kind} goes. Which words is it on?`,
      leave: `Leave it. No place changes, and the ${kind} stays on its words.`,
    },
    { comment: id, item, nth },
    [
      ...places.map(({ holder, words: around, spot }): NewFix => ({
        kind: 'comment-place',
        words: `The words in "${around}", in ${holder}.`,
        answer: answer(spot),
        of: spot,
      })),
      {
        kind: 'comment-out',
        words: isWhole
          ? `None of these. Only the old item keeps the ${kind}.`
          : `None of these. Take the ${kind} out.`,
        answer: answer(NO_PLACE),
      },
    ],
  );
}
