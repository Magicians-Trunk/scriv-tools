/** The library's errors of what a command compares, in the words of a command line. */
import { UsageError } from '@magicians/command-line/errors';
import { FixPickError } from '../compile/fix-picks.ts';
import { OtherChoiceError } from '../compile/other-choice.ts';
import { ChangedSinceReadError } from '../project/changed-since-read.ts';
import { fixError } from './fix-picks.ts';

/** The error of two choices of a format or a file type, with the option that says which. */
function choiceUsage({ message, differs, now, last }: OtherChoiceError): UsageError {
  switch (differs) {
    case 'format':
      return new UsageError(`${message} Give the format that wrote them with --format.`, [
        'format',
      ]);
    case 'file-type':
      return new UsageError(`${message} Give the type of the files with --file-type.`, [
        'file-type',
      ]);
    default:
      return new UsageError(
        `${message} The command would take the difference between the two for edits. Give --format "${last.name}" --file-type ${last.fileType}. To go by "${now.name}" for ${now.fileType}, compile with it and commit the files first.`,
        ['format', 'file-type'],
      );
  }
}

/** Does `work`, and tells the library's stops on what it compares as a command tells them. */
export async function inCommandWords<Result>(work: () => Promise<Result>): Promise<Result> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof OtherChoiceError) {
      throw choiceUsage(error);
    }
    if (error instanceof FixPickError) {
      throw fixError(error);
    }
    if (error instanceof ChangedSinceReadError) {
      throw new Error(
        `The command stopped and wrote nothing, since this changed after the command read it: ${error.changed}. Run the command again.`,
        { cause: error },
      );
    }
    throw error;
  }
}
