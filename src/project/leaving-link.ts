/**
 * The links that lead a write out of a folder: a project, or the output of a compile. A clone can hold
 * a link in place of any folder, so a write that follows one could change a file anywhere on the
 * computer.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { isOutside } from './files.ts';

/** A link that leads out of a folder. */
export interface LeavingLink {
  /** The link's own path. */
  link: string;
  /** Where it leads. */
  to: string;
}

/** Says that a save would write through a link that leads out of the project. */
export class LeavingLinkError extends Error {
  constructor(dir: string, { link, to }: LeavingLink) {
    super(
      `${link} is a link that leads out of ${dir}, to ${to}, so nothing was written. Remove the link, then try again.`,
    );
  }
}

/** Where a link leads that the system can't follow to its end, such as a link to nothing. */
const writtenIn = async (files: Pick<FileCalls, 'readlink'>, link: string) =>
  path.resolve(path.dirname(link), await files.readlink(link));

/**
 * The first link on the way from a folder to a path in it that leads out of the folder. A link to
 * nothing leads out too, since a write could make what it names. The folder itself can be a link.
 *
 * @param files - The file system that holds them.
 * @param folder - The folder.
 * @param at - A path in the folder, whose own last part can be a link too.
 * @returns The link, or none where the path stays in the folder, or the folder is not there.
 */
export async function linkOutOf(
  files: Pick<FileCalls, 'lstat' | 'readlink' | 'realpath'>,
  folder: string,
  at: string,
): Promise<LeavingLink | undefined> {
  const real = await files.realpath(folder).catch(() => undefined);
  let link = folder;
  for (const name of path.relative(folder, at).split('/')) {
    link = path.join(link, name);
    const found = await files.lstat(link).catch(() => undefined);
    if (real === undefined || found === undefined) {
      return undefined;
    }
    if (found.isSymbolicLink()) {
      const to = await files.realpath(link).catch(() => undefined);
      if (to === undefined || isOutside(real, to)) {
        return { link, to: to ?? (await writtenIn(files, link)) };
      }
    }
  }
  return undefined;
}

/**
 * Stops before a write or a removal goes through a linked folder of a project to a file outside it. A write or a
 * removal takes the place of a file that is itself a link, and leaves what the link leads to.
 *
 * @param files - The file system that holds the project.
 * @param dir - The project's `.scriv` folder.
 * @param changed - The full path of each file or folder that is to change.
 * @throws {@link LeavingLinkError} When a folder on the way to a file leads out.
 */
export async function refuseLeavingWrites(
  files: FileCalls,
  dir: string,
  changed: readonly string[],
): Promise<void> {
  const folders = new Set(changed.map((at) => path.dirname(at)));
  // What writes cut short left beside the project is no part of it.
  for (const folder of [...folders].filter((each) => !isOutside(dir, each))) {
    const leaving = await linkOutOf(files, dir, folder);
    if (leaving !== undefined) {
      throw new LeavingLinkError(dir, leaving);
    }
  }
}
