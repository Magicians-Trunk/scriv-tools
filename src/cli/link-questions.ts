/** The questions that `item ingest` asks of the links of a file with none. */
import type { Answers, Asking } from '@magicians/command-line/questions';
import { linkOutChoice, linkPlaceChoice } from '../compile/link-choices.ts';
import type { NO_PLACE } from '../markdown/followed-links.ts';
import type { KeptLink } from '../markdown/kept-links.ts';
import { askedFix } from './fix-picks.ts';

/**
 * What a person can do to be asked about a link that stays, for the line that names it. A run with
 * `--dry-run` or `--no-input` asks nothing.
 */
export const askedAgain = (args: { 'dry-run'?: boolean | undefined }): string =>
  `run this again in a terminal without ${args['dry-run'] ? '--dry-run or ' : ''}--no-input, and answer its question`;

/** The number of a link for its answer, where each question has one link. */
const ONLY = 0;

/** Whether the person takes out a link that a file has as plain words. */
export const takesLinkOut = async (
  link: KeptLink,
  input: Pick<Asking, 'no-input'>,
  answers: Answers,
): Promise<boolean> =>
  (await askedFix(linkOutChoice(link.file, link, ONLY), input, answers)) !== undefined;

/** The place that the person picks for a link whose words a file has at more than one place. */
export async function placesLink(
  link: KeptLink,
  places: readonly string[],
  input: Pick<Asking, 'no-input'>,
  answers: Answers,
): Promise<number | typeof NO_PLACE | undefined> {
  const fix = await askedFix(linkPlaceChoice(link.file, link, places, ONLY), input, answers);
  return fix?.answer.says === 'link-place' ? fix.answer.place : undefined;
}
