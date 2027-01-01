/** The command that git runs for each version of a file that it diffs: the file as readable text. */
import type { ArgsDef, CommandContext } from 'citty';
import { EXIT } from '@magicians/command-line/exit-codes';
import type { ExitCode } from '@magicians/command-line/exit-codes';
import { z } from 'zod';
import { readableText } from '../compare/readable-text.ts';
import { diskCalls } from '../project/local-files.ts';
import { defineInputCommand } from './input-command.ts';

/** The arguments of `version textconv`. */
const textconvArgs = {
  file: {
    type: 'positional',
    description: "The file: a page's .rtf file, a synopsis.txt file or a .scrivx file",
    required: true,
  },
} satisfies ArgsDef;

/** The whole input of `version textconv`. */
const textconvInput = z.object({ file: z.string() });

/** The readable text of a file, or none for a file that does not read as its name says. */
function textIfRead(file: string, bytes: Uint8Array): string | undefined {
  try {
    return readableText(file, bytes);
  } catch {
    return undefined;
  }
}

/**
 * Runs `version textconv` on its input. A file that does not read prints as it is, since git stops
 * its whole diff or log when a textconv command fails.
 */
async function runTextconv(
  _context: CommandContext<typeof textconvArgs>,
  { file }: z.infer<typeof textconvInput>,
): Promise<ExitCode> {
  const bytes = await diskCalls.readFile(file);
  const text = textIfRead(file, bytes);
  if (text === undefined && bytes.length > 0) {
    process.stderr.write(
      `scriv-tools version textconv could not read ${file}, so it printed the file as it is.\n`,
    );
  }
  process.stdout.write(text ?? bytes);
  return EXIT.done;
}

export const textconv = defineInputCommand({
  name: 'scriv-tools version textconv',
  meta: {
    description:
      'Print one file of a project as readable text, for git to diff. ' +
      "For a page's .rtf file, the command prints a line for each paragraph, with each footnote, annotation, link and picture in the paragraph under it. " +
      'For a .scrivx file, it prints the title of each binder item, then the ID and the fields of the item, and the project settings last. ' +
      'It leaves out what each save changes, such as dates. ' +
      'Any other file prints as it is. So does a file that is not whole, such as one with conflict marks, and then stderr says so. ' +
      'For a committed version, git gives the command a copy of the file with no project around it, so the text of a page does not name its item.',
  },
  args: textconvArgs,
  input: textconvInput,
  run: runTextconv,
});
