/** What git has staged for a file, which `compile --check` compares with the compile. */
import * as path from 'node:path';
import { UsageError } from '@magicians/command-line/errors';
import { openRepository } from '@magicians/git-repository';
import { stagedBytes } from '@magicians/git-repository/staged';
import { isOnDisk } from './on-disk.ts';

/** The folder nearest a path that is there: the closest one above it. */
async function folderAbove(file: string): Promise<string> {
  const above = path.dirname(file);
  return (await isOnDisk(above)) ? above : await folderAbove(above);
}

/**
 * The bytes git's index holds for `file`, or none when git does not track it. Stops when the file
 * is in no git repository, since there is nothing to compare with, and with the reason when git's
 * index or objects cannot be read.
 */
export async function staged(file: string): Promise<Uint8Array | undefined> {
  const absolute = path.resolve(file);
  const folder = await folderAbove(absolute);
  const repository = await openRepository(folder);
  if (repository === undefined) {
    throw new UsageError(
      `--check compares the files with what git has staged, but ${folder} is not in a git repository.`,
      ['check'],
    );
  }
  const rest = path.relative(folder, absolute).split(path.sep).join('/');
  const inside = repository.inside === '' ? rest : `${repository.inside}/${rest}`;
  // isomorphic-git fails with an Error, whose message is the reason.
  return stagedBytes(repository, inside).catch((failure: Error) => {
    throw new Error(
      `--check could not read what git has staged for ${absolute}: ${failure.message}`,
      {
        cause: failure,
      },
    );
  });
}
