/** The choice of a new file with the bytes of files that went. */
import type { FileCopies } from '../git/file-likeness.ts';
import { choiceOf, fileIn } from './fix-choice.ts';
import type { FixChoice, NewFix } from './fix-choice.ts';

/** Files in one sentence, such as "a.md, b.md and c.md". */
export const listed = (files: readonly string[], word: 'and' | 'or') =>
  [files.slice(0, -1).join(', '), files.at(-1)!].filter(Boolean).join(` ${word} `);

/** How many files a sentence names. */
const NAMED_FILES = 5;

/** The first of some files, and how many more there are, for `listed`. */
export const firstNamed = (files: readonly string[]): string[] => [
  ...files.slice(0, NAMED_FILES),
  ...(files.length > NAMED_FILES ? [`${files.length - NAMED_FILES} more`] : []),
];

/**
 * Which of the files that went with the same bytes a new file is.
 *
 * @param output - The path that the compile writes to.
 * @param file - The new file.
 * @param from - The files that went.
 * @param oid - The ID that git gives the bytes of them all.
 * @param isOneOfMore - Whether another new file has the same bytes too.
 */
export function copyChoice(
  output: string,
  file: string,
  { from, oid }: Pick<FileCopies, 'from' | 'oid'>,
  isOneOfMore: boolean,
): FixChoice {
  const went = listed(from, 'and');
  const which = from.length > 1 ? 'one of them' : `the file ${went}`;
  return choiceOf(
    output,
    {
      file,
      question: `${file} came with the text of ${went}, which went from the folder. More than one file holds that text, so the command can't tell which one moved. ${isOneOfMore ? 'Each file that went is one new file at most. ' : ''}Is ${file} ${which}?`,
      leave: 'Leave it, and change neither.',
    },
    { came: oid },
    [
      ...from.map((each): NewFix => ({
        kind: 'moved',
        words: `Yes, it is ${each}, which moved. Its items take the new path.`,
        answer: { says: 'moved', move: { from: each, to: file } },
        of: fileIn(output, each),
      })),
      {
        kind: 'new-file',
        words: `No, it is a new file. It makes new items, and the items of ${went} stay.`,
        answer: { says: 'new-file', file },
      },
    ],
  );
}
