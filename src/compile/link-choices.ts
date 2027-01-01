/** The choices of a link that the compile writes as its words. */
import { NO_PLACE } from '../markdown/followed-links.ts';
import type { KeptLink } from '../markdown/kept-links.ts';
import { choiceOf } from './fix-choice.ts';
import type { FixChoice, NewFix } from './fix-choice.ts';

/** Which it is of the links of the file with the same words and address, where there are more. */
const whichOf = ({ which }: KeptLink) =>
  which ? ` (link ${which.at} of ${which.of} with these words and this address in the file)` : '';

/** What names a link that the compile writes as its words, in its file. */
const keyOf = ({ text, address, which }: KeptLink) => ({ text, address, at: which?.at });

/**
 * Whether a link goes out that a file has as plain words.
 *
 * @param output - The path that the compile writes to.
 * @param link - The link.
 * @param number - The link's number, for the answer.
 */
export function linkOutChoice(output: string, link: KeptLink, number: number): FixChoice {
  const { file, text, address } = link;
  return choiceOf(
    output,
    {
      file,
      question: `${file}: the project links "${text}" to ${address}${whichOf(link)}, and the file has those words with no link. The compile converts no links, so either the compile or a person can have taken it out. Take the link out of the project?`,
      leave: 'No, keep the link.',
    },
    { plain: keyOf(link) },
    [
      {
        kind: 'link-out',
        words: 'Yes, take the link out.',
        answer: { says: 'link-out', number },
      },
    ],
  );
}

/**
 * Which words of a file a link goes on, whose words can be at more than one place.
 *
 * @param output - The path that the compile writes to.
 * @param link - The link.
 * @param places - The words of each place.
 * @param number - The link's number, for the answer.
 */
export function linkPlaceChoice(
  output: string,
  link: KeptLink,
  places: readonly string[],
  number: number,
): FixChoice {
  const { file, text, address } = link;
  return choiceOf(
    output,
    {
      file,
      question: `${file}: the words of the link "${text}" to ${address}${whichOf(link)} moved, and the compile converts no links, so the file does not show where the link goes. Which words does the project link?`,
      leave: 'Leave it. The link goes out too, and the result names it.',
    },
    { moved: keyOf(link) },
    [
      {
        kind: 'link-out',
        words: 'None of these. Take the link out.',
        answer: { says: 'link-place', number, place: NO_PLACE },
      },
      ...places.map((words, place): NewFix => ({
        kind: 'link-place',
        words: `The words in "${words}".`,
        answer: { says: 'link-place', number, place },
        of: [place, words],
      })),
    ],
  );
}
