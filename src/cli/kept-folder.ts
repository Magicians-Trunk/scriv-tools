/** Where a file or folder that a command line names stands in the folder that the project's order keeps. */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { UsageError } from '@magicians/command-line/errors';
import * as path from 'pathe';
import { isThere } from '../project/file-reads.ts';
import { isOutside } from '../project/files.ts';

/** What finds where a path leads. */
type PathReads = Pick<FileCalls, 'lstat' | 'realpath' | 'stat'>;

/** A path without the links that lead to it, in the letter case that the disk has. */
const realOf = async (reads: PathReads, at: string) => path.normalize(await reads.realpath(at));

/**
 * The paths that a source has, its own place first. A link to a file stands in the folder that holds the
 * link, and leads to another place.
 */
async function placesOf(reads: PathReads, source: string): Promise<string[]> {
  const real = await realOf(reads, source);
  if (!(await reads.lstat(source)).isSymbolicLink()) {
    return [real];
  }
  return [path.join(await realOf(reads, path.dirname(source)), path.basename(source)), real];
}

/**
 * The path of a file or folder in the folder that the order keeps, whichever path leads to it. Two files
 * of one path from two folders are two files, so one from another folder has no item of the kept one.
 *
 * @param reads - The disk.
 * @param source - The full path that the command line names.
 * @param kept - The full path of the folder that the order keeps, or none where it keeps none.
 * @returns The path. The one given, with no kept folder or where nothing is there yet.
 * @throws UsageError Where the source is not in the kept folder.
 */
export async function placeInKept(
  reads: PathReads,
  source: string,
  kept: string | undefined,
): Promise<string> {
  if (kept === undefined || source === kept || !(await isThere(reads, source))) {
    return source;
  }
  if (await isThere(reads, kept)) {
    const folder = await realOf(reads, kept);
    const inside = (await placesOf(reads, source)).find((each) => !isOutside(folder, each));
    if (inside !== undefined) {
      return path.join(kept, path.relative(folder, inside));
    }
  }
  throw new UsageError(
    `${source} is not in the folder of Markdown files that the project keeps, ${kept}. A file from another folder can have the path of a file there, and would change its items. So the command changed nothing. Give that folder, or a file or a folder in it. To take the files of another folder in, change the folder that the project keeps.`,
    ['path'],
  );
}
