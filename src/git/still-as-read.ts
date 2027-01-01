/**
 * The check that nothing changed since a read, such as while a question waited for the person: the
 * project's files, the Markdown files beside it, and the last commit.
 */
import * as path from 'pathe';
import { firstNamed, listed as inSentence } from '../compile/copy-choice.ts';
import type { FileCalls } from '@magicians/filesystem/file-calls';
import { lastCommitOf } from './committed-project.ts';
import { ChangedSinceReadError } from '../project/changed-since-read.ts';
import { bytesIfThere } from '../project/file-reads.ts';
import { isOutside, sameBytes } from '../project/files.ts';
import { FILES_AT_ONCE, pathsIn } from '../project/open-project.ts';
import { diskCalls } from '../project/local-files.ts';
import type { ReadProject } from '../project/open-project.ts';

/** The files that are in one list and not in the other. */
const differing = (some: ReadonlySet<string>, others: ReadonlySet<string>): string[] => [
  ...[...some].filter((file) => !others.has(file)),
  ...[...others].filter((file) => !some.has(file)),
];

/** Each file that the project read that holds other bytes now, or is gone. */
async function changedFiles({ files, fileSystem }: ReadProject): Promise<string[]> {
  const read = [...files.all()];
  const changed: string[] = [];
  for (let at = 0; at < read.length; at += FILES_AT_ONCE) {
    const some = await Promise.all(
      read.slice(at, at + FILES_AT_ONCE).map(async ([file, bytes]) => {
        const now = await bytesIfThere(fileSystem, file);
        return now !== undefined && sameBytes(now, bytes) ? [] : [file];
      }),
    );
    changed.push(...some.flat());
  }
  return changed;
}

/** Each file of a project that is no longer as the project read it, came or went. */
async function changedInProject(held: ReadProject): Promise<Set<string>> {
  const { dir, files, fileSystem } = held;
  const known = [...files.all().keys(), ...files.unread()].filter((file) => !isOutside(dir, file));
  return new Set([
    ...(await changedFiles(held)),
    ...differing(new Set(known), new Set(await pathsIn(fileSystem, dir))),
  ]);
}

/**
 * Stops a write that goes by a read of a project, where the project is no longer as it was read.
 *
 * @param held - The project, as opened and not changed since.
 * @throws {@link ChangedSinceReadError} Which files changed.
 */
export async function refuseChangedProject(held: ReadProject): Promise<void> {
  const changed = await changedInProject(held);
  if (changed.size > 0) {
    throw new ChangedSinceReadError(inSentence(firstNamed([...changed]), 'and'));
  }
}

/**
 * Reads the last commit and the list of the Markdown files now, and gives the check for the time right
 * before a write.
 *
 * @param project - The project's `.scriv` folder.
 * @param markdown - Lists the Markdown files that the caller reads, by their full paths.
 * @param fileSystem - The file system that holds them all. The disk by default.
 * @returns What rejects with a {@link ChangedSinceReadError} where the project, one of those files, or
 *   the last commit is no longer as it was read. Call it before the first write.
 */
export async function stillAsRead(
  project: string,
  markdown: () => Promise<string[]>,
  fileSystem: FileCalls = diskCalls,
): Promise<(held: ReadProject) => Promise<void>> {
  const commit = await lastCommitOf(path.dirname(project), fileSystem);
  const listed = new Set(await markdown());
  return async (held) => {
    const changed = new Set([
      ...(await changedInProject(held)),
      ...differing(listed, new Set(await markdown())),
    ]);
    const names = [
      ...firstNamed([...changed]),
      ...((await lastCommitOf(path.dirname(project), fileSystem)) === commit
        ? []
        : ['the last commit']),
    ];
    if (names.length > 0) {
      throw new ChangedSinceReadError(inSentence(names, 'and'));
    }
  };
}
