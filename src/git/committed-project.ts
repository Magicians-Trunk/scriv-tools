/**
 * A project as git last committed it: the files of its folder at HEAD, each read into memory as a
 * call needs it, so that the uncompile can compile the project as it was at the last commit.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { Errors, TREE, readBlob, resolveRef, walk } from 'isomorphic-git';
import { at, openRepository } from '@magicians/git-repository';
import type { Repository } from '@magicians/git-repository';
import type { FileOrigin } from '../project/unread-files.ts';
import { diskCalls } from '../project/local-files.ts';
import { memoryFiles } from '../project/memory-files.ts';
import type { MemoryFiles } from '../project/memory-files.ts';
import { NoRepositoryError, NotCommittedError } from '../project/project-path.ts';
import { openInMemory } from '../project/project.ts';
import type { Project } from '../project/project.ts';

/** What stopped a read of a file at a commit, in words that name both. */
function notRead(file: string, commit: string, failed: Error): never {
  const why =
    failed instanceof Errors.NotFoundError
      ? `The git repository does not hold ${file} as commit ${commit} has it. Its object is missing.`
      : `scriv-tools could not read ${file} at commit ${commit}: ${failed.message}`;
  throw new Error(why, { cause: failed });
}

/** The mode of a link in a tree of git's. */
const LINK_MODE = 0o120000;

/** A file as a commit holds it. */
interface CommittedFile {
  /** The ID of its blob. */
  oid: string;
  /** Whether it is a link, whose blob holds only the path that it leads to. */
  isLink: boolean;
}

/**
 * The files of a commit as the origin of files in memory. It finds each by the ID of its blob, so a
 * later commit changes nothing that it reads. Git's objects are files that nothing holds open
 * between two reads, so a repository that goes away stops only the next read.
 */
const originAt = (
  repository: Repository,
  commit: string,
  blobs: ReadonlyMap<string, CommittedFile>,
): FileOrigin => ({
  read: (file) => blobBytes(repository, commit, file, blobs.get(file)!),
});

/** The bytes of a file at a commit, by the ID of its blob. A link has none of its own. */
async function blobBytes(
  repository: Repository,
  commit: string,
  file: string,
  { oid, isLink }: CommittedFile,
): Promise<Uint8Array> {
  if (isLink) {
    throw new Error(
      `${file} is a link at commit ${commit}, and scriv-tools reads no file through a link of a commit. Put what the link leads to in its place, and commit it.`,
    );
  }
  const found = await readBlob({ ...at(repository), oid }).catch((failed: Error) =>
    notRead(file, commit, failed),
  );
  return found.blob;
}

/**
 * Opens a project as git last committed it. The files of its folder come from the commit that HEAD
 * names as it opens. The project reads each from git when a call first needs it, and then keeps it
 * in memory. A read that fails names the file and the commit. A save of it writes nothing to the
 * disk.
 *
 * @param input - The project's `.scrivx` file or `.scriv` folder.
 * @param beside - Files and folders outside the folder that the project's files hold too, each as the
 *   same commit has it. One that the commit does not hold, or in another repository, is not there.
 * @param fileSystem - The file system that holds the repository. The disk by default. An edit reads a
 *   new picture outside the project from it, as it is there now.
 * @param options - Whether an edit stops on a new picture outside the project, in place of the read.
 * @returns The project as committed.
 * @throws {@link NoRepositoryError} When the folder is in no git repository.
 * @throws {@link NotCommittedError} When the last commit holds no project there, or there is no
 *   commit yet. Its message says which, and how to commit the project.
 * @throws The error of git's read of HEAD, when it fails for another cause than no commit.
 */
export async function committedProject(
  input: string,
  beside: readonly string[] = [],
  fileSystem: FileCalls = diskCalls,
  { refusesOutsideFiles }: { refusesOutsideFiles?: boolean | undefined } = {},
): Promise<Project> {
  const { absolute, folder, repository, inside, commit } = await headOf(input, fileSystem);
  const found = await blobsAt(repository, commit, inside, folder);
  if (found.length === 0) {
    throw notCommitted(`The last commit holds no project at ${folder}.`);
  }
  const blobs = new Map(found);
  for (const given of beside) {
    for (const [file, blob] of await besideAt(repository, commit, given, fileSystem)) {
      blobs.set(file, blob);
    }
  }
  const outside = { reads: fileSystem, isRefused: refusesOutsideFiles, taken: new Set<string>() };
  const origin = { ...originAt(repository, commit, blobs), outside };
  const files = memoryFiles([], blobs.keys(), origin);
  return await openInMemory(absolute, files);
}

/**
 * The files that the last commit of a project holds at a path outside the project's folder. A path that
 * the commit does not hold, or in another repository, gives none, and neither does a link.
 *
 * @param input - The project's `.scrivx` file or `.scriv` folder.
 * @param beside - The full path of the file or the folder.
 * @param fileSystem - The file system that holds the repository. The disk by default.
 * @returns The files in memory, by their full paths. Git reads each as a call first needs it.
 */
export async function filesBeside(
  input: string,
  beside: string,
  fileSystem: FileCalls = diskCalls,
): Promise<MemoryFiles> {
  const { repository, commit } = await headOf(input, fileSystem);
  const found = await besideAt(repository, commit, beside, fileSystem);
  const blobs = new Map(found.filter(([, { isLink }]) => !isLink));
  return memoryFiles([], blobs.keys(), originAt(repository, commit, blobs));
}

/**
 * The commit that HEAD names in the repository of a folder.
 *
 * @param folder - The folder.
 * @param fileSystem - The file system that holds the repository. The disk by default.
 * @returns The commit's ID, or none for a folder in no repository, or in one with no commit yet.
 */
export async function lastCommitOf(
  folder: string,
  fileSystem: FileCalls = diskCalls,
): Promise<string | undefined> {
  const repository = await openRepository(folder, fileSystem);
  return repository && (await resolveRef({ ...at(repository), ref: 'HEAD' }).catch(noCommitYet));
}

/** The folder of a project, its git repository, and the commit that HEAD names there. */
async function headOf(input: string, fileSystem: FileCalls) {
  const absolute = path.resolve(input);
  const folder = path.extname(absolute) === '.scrivx' ? path.dirname(absolute) : absolute;
  const repository = await openRepository(path.dirname(folder), fileSystem);
  if (repository === undefined) {
    throw new NoRepositoryError(folder);
  }
  const commit = await resolveRef({ ...at(repository), ref: 'HEAD' }).catch(noCommitYet);
  if (commit === undefined) {
    throw notCommitted(
      `The git repository of ${folder} has no commit yet, so the project has no last commit.`,
    );
  }
  return { absolute, folder, repository, inside: insideOf(repository, folder), commit };
}

/**
 * The blob of each file that a commit holds at a path or under it.
 *
 * @param inside - The path in the repository.
 * @param full - The full path of the same file or folder.
 * @returns Each file's full path, with its blob.
 */
async function blobsAt(
  repository: Repository,
  commit: string,
  inside: string,
  full: string,
): Promise<[file: string, blob: CommittedFile][]> {
  return await walk({
    ...at(repository),
    trees: [TREE({ ref: commit })],
    map: async (filepath, [entry]) => {
      if (filepath === '.' || inside.startsWith(`${filepath}/`)) {
        return undefined;
      }
      if (filepath !== inside && !filepath.startsWith(`${inside}/`)) {
        return null;
      }
      if ((await entry!.type()) !== 'blob') {
        return undefined;
      }
      const isLink = (await entry!.mode()) === LINK_MODE;
      return [path.join(full, filepath.slice(inside.length)), { oid: await entry!.oid(), isLink }];
    },
  });
}

/** The blob of a file, or of each file in a folder, as a commit has it. None that it does not hold. */
async function besideAt(
  repository: Repository,
  commit: string,
  given: string,
  fileSystem: FileCalls,
): Promise<[file: string, blob: CommittedFile][]> {
  const own = await openRepository(path.dirname(given), fileSystem);
  return own?.top === repository.top
    ? await blobsAt(repository, commit, insideOf(own, given), given)
    : [];
}

/** The path in a repository of what is in the folder that opened it. */
function insideOf(repository: Repository, full: string): string {
  const name = path.basename(full);
  return repository.inside === '' ? name : `${repository.inside}/${name}`;
}

/** Nothing, for a HEAD that names no commit yet. Throws any other error, such as a circular ref. */
export function noCommitYet(error: unknown): undefined {
  if (!(error instanceof Errors.NotFoundError)) {
    throw error;
  }
  return undefined;
}

/** The error of a project that no commit holds: why, and how to commit it. */
const notCommitted = (why: string) =>
  new NotCommittedError(
    `${why} Commit the project with git add and git commit, then run the command again.`,
  );
