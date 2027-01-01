/**
 * The files Scrivener keeps in a project for one person or one sitting, its backups there, and the
 * Finder's `.DS_Store` files.
 */
import * as path from 'pathe';
import { isNameBeside } from './beside-project.ts';
import { notThere } from './file-reads.ts';
import type { Project } from './project.ts';
import { finderFile } from './files.ts';

/** What Scrivener keeps for one person or one sitting, by its path in the project. */
const PER_SITTING = new Set([
  'Settings/ui.plist',
  'Settings/ui-common.xml',
  'Settings/recents.txt',
  'Files/user.lock',
  'Files/binder.autosave',
  'Files/search.indexes',
  'Files/writing.history',
]);

/**
 * What ends the name a file goes by while the library writes it, beside where it will be or beside
 * its project's `.scriv` (see: `temporaryFor`). One left by a write cut short is no project's file.
 */
export const WRITING = '.scriv-tools-writing';

/** A backup's name: `binder.backup`, or a `.bak` file or zip. */
const BACKUP = /\.(?:backup|bak\d*(?:\.zip)?)$/;

/**
 * Whether Scrivener keeps a file of a project for one person or one sitting, or as a backup,
 * rather than as part of the project. These are the window's layout and recent items, the lock it
 * holds while the project is open, the search index, the writing history, its Quick Look preview,
 * and `binder.backup` and `.bak` files. A `.DS_Store` is the Finder's, not Scrivener's, and the
 * function takes it wherever it is.
 *
 * @param file - The file's path inside the project, such as `Files/user.lock`.
 * @returns Whether it is one of those.
 */
export const isSittingFile = (file: string): boolean =>
  PER_SITTING.has(file) ||
  finderFile(file) ||
  file.startsWith('QuickLook/') ||
  BACKUP.test(path.basename(file));

/** No names in a folder that is not there: any other failure stays. */
function noNamesWhereNoFolder(failed: unknown): string[] {
  if (notThere(failed)) {
    return [];
  }
  throw failed;
}

/** A save refused because writes cut short left files beside the project. */
export class LeftoverWritesError extends Error {
  /** The files they left. */
  readonly files: string[];

  constructor(files: string[]) {
    const one = files.length === 1;
    super(
      `A write cut short left ${one ? 'a file' : 'files'} beside the project, so the save stopped and changed nothing: ${files.join(', ')}. To remove ${one ? 'it' : 'them'} and save, save again with the remove-leftovers option.`,
    );
    this.name = 'LeftoverWritesError';
    this.files = files;
  }
}

/**
 * The files that writes cut short left beside a project, for a change that is about to write to
 * it. Each has the name that `nameBeside` gives, with {@link WRITING} at its end (see:
 * `temporaryFor`). It lists the folder that holds the project, on the file system that the project
 * was read from, and reads no file. They come in the order of their names. Where that folder is not
 * there, there are none.
 *
 * @param project - The project: its `.scriv` folder, and where its files are.
 * @param remove - Whether the change removes them first, as `--remove-leftovers` tells it to.
 * @returns Their paths, for the change to remove.
 * @throws {@link LeftoverWritesError} When there are some, and `remove` is not set.
 */
export async function leftoversToRemove(
  { dir, files, fileSystem = files.promises }: Pick<Project, 'dir' | 'files' | 'fileSystem'>,
  remove: boolean | undefined,
): Promise<string[]> {
  const holder = path.dirname(dir);
  const leftovers = (await fileSystem.readdir(holder).catch(noNamesWhereNoFolder))
    .filter((name) => isNameBeside(dir, name, WRITING))
    .toSorted()
    .map((name) => path.join(holder, name));
  if (leftovers.length > 0 && !remove) {
    throw new LeftoverWritesError(leftovers);
  }
  return leftovers;
}
