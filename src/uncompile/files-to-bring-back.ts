/** The compiled files that an uncompile has something to say of, for a look that writes nothing. */
import { differingFiles } from '../compile/compile-differs.ts';
import { changedFiles } from './changed-files.ts';
import type { ChangedFile, LookChanges } from './changed-files.ts';
import { comparedWith, otherwiseLines, writtenTexts } from './compile-check.ts';
import { readWithLast } from './read-uncompile.ts';
import type { UncompileRead } from './read-uncompile.ts';
import { settledFiles } from './shown-choices.ts';
import { readingAs, writtenIn } from './setting-choices.ts';
import { waitingChanges } from './uncompile-changes.ts';
import type { LastCompile, UncompileFiles } from './uncompile-models.ts';

/**
 * What an uncompile reads, where a look knows which files are not as the last commit's compile wrote
 * them. Any other file needs no read.
 */
export async function apartRead(
  given: UncompileFiles,
  last: LastCompile,
  apart: readonly string[],
): Promise<UncompileRead> {
  const others = new Set([...last.texts.keys()].filter((file) => !apart.includes(file)));
  const found = await readWithLast(given, last);
  return readingAs(found, writtenIn(found, others, last.texts));
}

/**
 * The files in which the uncompile has a change, one that comes in or one that stays out, and those
 * that the project compiles otherwise than for no change of its own, as the end of the uncompile
 * names them.
 *
 * @param given - The project, its compiled files, and the file system that holds them.
 * @param last - The project at the last commit, with what its compile wrote.
 * @param apart - The files that are not as that compile wrote them.
 * @returns The files that differ, in the order of their paths, each with its changes.
 */
export async function filesToBringBack(
  given: UncompileFiles,
  last: LastCompile,
  apart: readonly string[],
): Promise<ChangedFile[]> {
  const read = await apartRead(given, last, apart);
  return await saidFiles(await waitingChanges(read), read, apart);
}

/** The files that some changes of an uncompile say something of, each with its changes. */
export async function saidFiles(
  changed: LookChanges,
  read: UncompileRead,
  apart: readonly string[],
): Promise<ChangedFile[]> {
  const { from, set, report } = changed;
  const { changes, moved, newFiles, gone } = report;
  const links = [...(set.wordLinks?.kept.values() ?? [])];
  const named = [changes, moved, newFiles, gone, links].flat().map(({ file }) => file);
  const settled = settledFiles(changed, changed.picked);
  const said = new Set([...named, ...read.toolFiles, ...settled]);
  const otherwise = new Map<string, string>();
  const quiet = new Set(apart.filter((file) => !said.has(file)));
  if (quiet.size > 0) {
    const { model, options } = from.models;
    const texts = await writtenTexts(model, read.given.output, options);
    const after = new Map([...texts].filter(([file]) => quiet.has(file)));
    const differing = await differingFiles({
      ...(await comparedWith(from, set)),
      before: texts,
      after,
    });
    for (const each of differing.filter(({ isOwn }) => !isOwn)) {
      said.add(each.file);
      otherwise.set(each.file, otherwiseLines([each])[0]!);
    }
  }
  return await changedFiles(changed, [...said].toSorted(), otherwise);
}
