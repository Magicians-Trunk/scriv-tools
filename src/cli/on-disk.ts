/** What the commands do with files on the disk that are not a project's own. */
import * as path from 'node:path';
import { UsageError } from '@magicians/command-line/errors';
import { EXIT } from '@magicians/command-line/exit-codes';
import { z } from 'zod';
import { diskCalls } from '../project/local-files.ts';
import { WRITING } from '../project/sitting-files.ts';
import { temporaryBeside, writeFileWholeAsync } from '../project/whole-writes.ts';

/** Whether something is at a path of the disk. A path that the system can't look at holds nothing. */
export const isOnDisk = (at: string): Promise<boolean> =>
  diskCalls.access(at).then(
    () => true,
    () => false,
  );

/**
 * The path that an output option names, with no extension. An output that ends in a slash is a folder,
 * and the file in it takes the name of the project.
 *
 * @param output - The path, as the command line gives it.
 * @param project - The project's `.scriv` folder, or the `.scrivx` file in it.
 */
export const outputIn = (output: string, project: string): string =>
  /[/\\]$/.test(output) ? path.join(output, path.basename(project, path.extname(project))) : output;

/** The file that a compile to one file writes, by its output option, as {@link outputIn} reads it. */
export function outputFile(output: string, project: string): string {
  const at = outputIn(output, project);
  return at === output ? output : `${at}.md`;
}

/** The option of a command that writes a file which can be there already. */
export const replaceArg = {
  replace: {
    type: 'boolean',
    description: 'Replace the file where it is there already. What it holds goes.',
  },
} as const;

/** The input of the option in {@link replaceArg}. */
export const replaceInput = { replace: z.boolean().optional() };

/**
 * Stops on a file that is there already, where the command line does not say to replace it.
 *
 * @throws UsageError Which file.
 */
export async function keepFile(file: string, { replace }: { replace?: boolean | undefined }) {
  if (!replace && (await isOnDisk(file))) {
    throw new UsageError(
      `${file} is there already, so the command wrote nothing. Give another path, or add --replace to replace the file.`,
      ['replace'],
      EXIT.alreadyThere,
    );
  }
}

/**
 * Writes a file whole in a folder that is there. The temporary file has the file's own name in its
 * own, so an error that names it says which file the command could not write.
 */
export const writeWhole = (file: string, content: string | Uint8Array): Promise<void> =>
  writeFileWholeAsync(diskCalls, file, content, temporaryBeside(file, WRITING));

/** Writes a file whole, and makes the folders on its way. */
export async function writeOnDisk(file: string, content: string | Uint8Array): Promise<void> {
  await diskCalls.mkdir(path.dirname(file), { recursive: true });
  await writeWhole(file, content);
}
