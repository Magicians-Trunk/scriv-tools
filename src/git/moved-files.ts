/**
 * The ingest's step that pairs the files under a folder that moved or were renamed since the last
 * commit, so that the uncompile can follow a compiled file to its new path. The step's settings
 * decide, and the repository's own rename settings where they say nothing, as for `git status`.
 */
import type { FileCalls } from '@magicians/filesystem/file-calls';
import * as path from 'pathe';
import { hashBlob, readBlob, resolveRef, STAGE, TREE, walk, WORKDIR } from 'isomorphic-git';
import type { WalkerEntry } from 'isomorphic-git';
import { at, openRepository } from '@magicians/git-repository';
import { readConfig } from '@magicians/git-repository/config';
import type { GitConfig } from '@magicians/git-repository/config';
import type { Repository } from '@magicians/git-repository';
import { worktreeStatus } from '@magicians/git-repository/worktree-status';
import { diskCalls } from '../project/local-files.ts';
import { NoRepositoryError } from '../project/project-path.ts';
import { noCommitYet } from './committed-project.ts';
import { copiesIn, renamePairs } from './file-likeness.ts';
import type { DiffSide, FileCopies, FileMove } from './file-likeness.ts';
import { COMPARED_WITH } from './moved-files-settings.ts';
import type { MovedFilesSettings } from './moved-files-settings.ts';

/** A file that only one side holds, by its path from the top, before a read of its bytes. */
interface OneSide {
  path: string;
  side: 'head' | 'now';
  entry: WalkerEntry;
}

/** What the pairing of a folder's files comes to. */
export interface MovedFiles {
  /** Each file that moved, from its old path to its new one. */
  moved: FileMove[];
  /**
   * Those of `moved` whose bytes on the disk differ from those of the last commit, so that only
   * their likeness pairs them.
   */
  alike: FileMove[];
  /**
   * The files that went and came with the same bytes, where more than one did. Nothing tells which
   * one moved where, so none of them is in `moved`.
   */
  copies: FileCopies[];
  /** Each file of the working tree that is too large to read, so that it pairs with none. */
  tooLarge: string[];
}

/** The most bytes that Node reads of a file at once: a byte less than 2 GiB. */
export const MOST_BYTES = 2 ** 31 - 1;

/** What a command says of a file that is too large to read. */
export const tooLargeLine = (file: string) =>
  `${file} is 2 GiB or larger, so the command did not read it to find what moved.`;

/** What the pairing comes to where no file can pair. */
const NONE_MOVED: MovedFiles = { moved: [], alike: [], copies: [], tooLarge: [] };

/** The factors of the suffixes that git's whole numbers in config can take. */
const SUFFIXES: Readonly<Record<string, number>> = { k: 1024, m: 1024 ** 2, g: 1024 ** 3 };

/** A whole number from config, as git's `git_config_int` reads it, with its `k`, `m` or `g`. */
function configNumber(value: string): number {
  const factor = SUFFIXES[value.at(-1)!.toLowerCase()];
  return Number.parseInt(factor === undefined ? value : value.slice(0, -1), 10) * (factor ?? 1);
}

/**
 * The rename limit that the repository's config gives `git status`: `status.renameLimit`, else
 * `diff.renameLimit`. None where neither is there, or where it is below 0, which both mean git's
 * default. 0 has no end.
 */
function configLimit(config: GitConfig): number | undefined {
  const value = config.get('status.renameLimit') ?? config.get('diff.renameLimit');
  const limit = value === undefined ? -1 : configNumber(value);
  return limit < 0 ? undefined : limit;
}

/**
 * A file with what the pairing reads of it. A file of the working tree takes the ID of the bytes it
 * holds now, since the index can keep the ID of the bytes before them.
 */
async function withBytes(
  repository: Repository,
  { path: filepath, entry }: OneSide,
): Promise<DiffSide> {
  const mode = await entry.mode();
  const content = await entry.content();
  if (content !== undefined) {
    const { oid } = await hashBlob({ object: content });
    return { path: filepath, mode, oid, bytes: content };
  }
  // The index holds only the ID of a file's bytes.
  const oid = await entry.oid();
  const { blob } = await readBlob({ ...at(repository), oid });
  return { path: filepath, mode, oid, bytes: blob };
}

/** Whether a walk goes to a path from the top: a file that counts, or a folder above one. */
type Counts = (filepath: string) => boolean;

/** The paths at `inside` and under it, and the folders above it. All of them where it is the top. */
const countsUnder =
  (inside: string): Counts =>
  (filepath) =>
    inside === '' ||
    filepath === inside ||
    filepath.startsWith(`${inside}/`) ||
    inside.startsWith(`${filepath}/`);

/**
 * The files at `inside` and under it that only the last commit or only the working tree holds, and
 * the folders above them. A file that git ignores and does not track is none of them.
 */
async function countsApart(repository: Repository): Promise<Counts> {
  const { inside } = repository;
  const rows = await worktreeStatus(repository, inside === '' ? {} : { filepaths: [inside] });
  const apart = rows
    .filter(([, head, workdir]) => (head === 0) !== (workdir === 0))
    .map(([filepath]) => filepath);
  const above = apart.flatMap((filepath) =>
    filepath.split('/').map((_, depth, names) => names.slice(0, depth + 1).join('/')),
  );
  const counted = new Set(above);
  return (filepath) => counted.has(filepath);
}

/** Each file under the repository's folder that the last commit holds, or the other side, alone. */
async function filesApart(
  repository: Repository,
  compareWith: MovedFilesSettings['compareWith'],
): Promise<OneSide[]> {
  const onDisk = compareWith === COMPARED_WITH.workingTree;
  const counts = onDisk ? await countsApart(repository) : countsUnder(repository.inside);
  const found: OneSide[] = await walk({
    ...at(repository),
    trees: [TREE({ ref: 'HEAD' }), onDisk ? WORKDIR() : STAGE()],
    map: async (filepath, [head, now]): Promise<OneSide | null | undefined> => {
      if (filepath === '.') {
        return undefined;
      }
      if (!counts(filepath)) {
        return null;
      }
      const [was, is] = await Promise.all([head?.type(), now?.type()]);
      // Where one side holds a submodule, git takes the path as changed, not as gone or come.
      if (was === 'commit' || is === 'commit' || (was === 'blob') === (is === 'blob')) {
        return undefined;
      }
      return was === 'blob'
        ? { path: filepath, side: 'head', entry: head! }
        : { path: filepath, side: 'now', entry: now! };
    },
  });
  return found;
}

/**
 * Whether a file of the working tree is too large to read. The size comes from the file system
 * itself, since isomorphic-git keeps only 32 bits of it.
 */
async function isTooLarge(
  { top, fs }: Repository,
  { path: filepath }: Pick<OneSide, 'path'>,
): Promise<boolean> {
  const { size } = await fs.promises.lstat(path.join(top, filepath));
  return size > MOST_BYTES;
}

/**
 * The ID of the bytes that the disk holds at each of these paths from the top, by the path. None
 * for a folder, or for a file that is too large to read.
 */
async function idsOnDisk(
  repository: Repository,
  paths: readonly string[],
): Promise<Map<string, string | undefined>> {
  const wanted = new Set(paths);
  const ids = new Map<string, string | undefined>();
  await walk({
    ...at(repository),
    trees: [WORKDIR()],
    map: async (filepath, [entry]) => {
      if (!wanted.has(filepath)) {
        return paths.some((each) => filepath === '.' || each.startsWith(`${filepath}/`))
          ? undefined
          : null;
      }
      const large = await isTooLarge(repository, { path: filepath });
      const content = large ? undefined : await entry!.content();
      const hashed = content === undefined ? undefined : await hashBlob({ object: content });
      ids.set(filepath, hashed?.oid);
      return null;
    },
  });
  return ids;
}

/**
 * The files under `folder` that moved or were renamed since the last commit: each file that the
 * last commit holds and the index does not, paired with a file that the index holds and the last
 * commit does not, as git pairs them (see `renamePairs`). Files with the same bytes pair only where
 * one went and one came. The settings can take the working tree in the index's place, and give the
 * threshold and the limit. The repository's `status.renames`, else its `diff.renames`, can turn
 * renames off. Its `status.renameLimit`, else its `diff.renameLimit`,
 * gives the limit where the settings give none. An entry that is no file, such as a submodule, has
 * no part, and neither does the file that it takes the place of. It reads no file where none went
 * or none came.
 *
 * @param folder - The folder whose files count, such as a compile's output folder.
 * @param settings - The step's settings, as the Source step of the compile holds them.
 * @param fileSystem - The file system that holds the repository. The disk by default.
 * @returns Each moved file, from its old path to its new one, those of them whose bytes differ, the
 *   files with the same bytes that nothing tells apart, and each file too large to read. Each path is under `folder` as it was given. Given the compile's
 *   output folder as the compile takes it, those are the paths of the compile's files.
 * @throws {@link NoRepositoryError} When the folder is in no git repository.
 */
export async function movedFiles(
  folder: string,
  settings?: MovedFilesSettings,
  fileSystem: FileCalls = diskCalls,
): Promise<MovedFiles> {
  const repository = await openRepository(folder, fileSystem);
  if (repository === undefined) {
    throw new NoRepositoryError(folder);
  }
  return await movedIn(repository, folder, settings);
}

/**
 * The files that moved, as `movedFiles` gives them. None where the folder is in no git repository,
 * or in one with no commit, since such a folder has no last commit to compare with.
 */
export async function movedSinceCommit(
  folder: string,
  settings?: MovedFilesSettings,
  fileSystem: FileCalls = diskCalls,
): Promise<MovedFiles> {
  const repository = await openRepository(folder, fileSystem);
  const commit =
    repository && (await resolveRef({ ...at(repository), ref: 'HEAD' }).catch(noCommitYet));
  return commit === undefined ? NONE_MOVED : await movedIn(repository!, folder, settings);
}

/** The files under a folder of a repository that moved since its last commit. */
async function movedIn(
  repository: Repository,
  folder: string,
  settings: MovedFilesSettings = {},
): Promise<MovedFiles> {
  const config = await readConfig(repository);
  if (!(config.isOn('status.renames') ?? config.isOn('diff.renames') ?? true)) {
    return NONE_MOVED;
  }
  const files = await filesApart(repository, settings.compareWith);
  const gone = files.filter(({ side }) => side === 'head');
  const came = files.filter(({ side }) => side === 'now');
  if (gone.length === 0 || came.length === 0) {
    return NONE_MOVED;
  }
  const onDisk = settings.compareWith === COMPARED_WITH.workingTree;
  const large = onDisk
    ? await Promise.all(came.map((file) => isTooLarge(repository, file)))
    : came.map(() => false);
  const read = (sides: OneSide[]) => Promise.all(sides.map((each) => withBytes(repository, each)));
  const [old, now] = await Promise.all([
    read(gone),
    read(came.filter((_, index) => !large[index])),
  ]);
  const { likeness, limit = configLimit(config) } = settings;
  const given = (filepath: string) =>
    path.join(folder, path.posix.relative(repository.inside, filepath));
  const copies = copiesIn(old, now);
  const copied = new Set(copies.flatMap(({ from, to }) => [...from, ...to]));
  const single = (sides: DiffSide[]) => sides.filter((side) => !copied.has(side.path));
  const pairs = renamePairs(single(old), single(now), { likeness, limit });
  const before = new Map(old.map(({ path: filepath, oid }) => [filepath, oid]));
  const after = await idsOnDisk(
    repository,
    pairs.map(({ to }) => to),
  );
  const under = ({ from, to }: FileMove) => ({ from: given(from), to: given(to) });
  return {
    moved: pairs.map(under),
    alike: pairs.filter(({ from, to }) => before.get(from) !== after.get(to)).map(under),
    copies: copies.map(({ oid, from, to }) => ({ oid, from: from.map(given), to: to.map(given) })),
    tooLarge: came.filter((_, index) => large[index]).map(({ path: filepath }) => given(filepath)),
  };
}
