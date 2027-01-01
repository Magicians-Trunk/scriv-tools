/**
 * The moved files of an ingest by the rules of the Source step. A file with the same bytes as one
 * that went is that file. The command asks where only their likeness pairs two files, and where
 * more than one file holds the same bytes.
 */
import type { Answers } from '@magicians/command-line/questions';
import * as path from 'pathe';
import { movedSinceCommit, tooLargeLine } from '../git/moved-files.ts';
import type { FileCopies, FileMove } from '../git/file-likeness.ts';
import type { MovedFilesSettings } from '../git/moved-files-settings.ts';
import { followFolders, followMove, heldMoves, heldPaths } from '../markdown/moved-in.ts';
import type { HeldMove, HeldPaths } from '../markdown/moved-in.ts';
import { isThere } from '../project/file-reads.ts';
import type { ReadProject } from '../project/open-project.ts';
import type { ScrivenerModel } from '../project/model.ts';
import { pickedCopies } from '../uncompile/settled-copies.ts';
import { askedMove, unsureLine } from './moved-questions.ts';
import { givenFixes } from './fix-picks.ts';
import type { FixAsking } from './fix-picks.ts';

/** What the moved files of an ingest come to. */
export interface MovedInto {
  /**
   * The files that moved, by their paths from the folder, also those whose items took the new path
   * in an ingest before this one.
   */
  pairs: FileMove[];
  /** Each file that moved, whose items took its new path, then each folder that moved. */
  moved: HeldMove[];
  /** Each new file that stays out of the project, by its path from the folder, with why. */
  leftOut: Map<string, string>;
  /** Each file that is too large to read, in words. */
  warnings: string[];
}

/** The files that an ingest takes in. */
export interface FilesIn {
  /** The folder that the paths start from. */
  root: string;
  /** Each file, by its path from the folder. */
  files: readonly string[];
}

/** The new files that come in, each of which can be a file that went. */
interface Coming {
  /** Whether a path from the folder is a file that comes in. */
  comes: (file: string) => boolean;
  /** Whether the folder lacks a file, by its path from there. */
  went: (file: string) => boolean;
}

/** The files with the same bytes whose items the project holds, and that come in as no item's. */
const heldCopies = (held: HeldPaths, { comes, went }: Coming, copies: readonly FileCopies[]) =>
  copies
    .map(({ oid, from, to }) => ({
      oid,
      from: from.filter((file) => went(file) && held.has(file)),
      to: to.filter((file) => comes(file) && !held.has(file)),
    }))
    .filter(({ from }) => from.length > 0);

/**
 * Pairs the files that moved with the items that hold them, and gives those items the new paths, in
 * memory. It asks about each pair whose bytes differ, and about files with the same bytes, before it
 * changes an item. Ctrl+C at a question stops the command.
 *
 * @param project - The project, as the command read it.
 * @param model - The model of the same project, with its compile format.
 * @param field - The custom field that holds each path.
 * @param into - The files that come in.
 * @param settings - The settings of the pairing, as the Source step holds them.
 * @param input - The command's input, with its `--no-input` and its `--dry-run`.
 * @param answers - The answers of the command run, which all its questions read.
 */
export async function movedInto(
  { fileSystem }: Pick<ReadProject, 'fileSystem'>,
  model: ScrivenerModel,
  field: string,
  { root, files }: FilesIn,
  settings: MovedFilesSettings | undefined,
  input: FixAsking,
  answers: Answers,
): Promise<MovedInto> {
  const found = await movedSinceCommit(root, settings);
  const inside = (file: string) => path.relative(root, file);
  const coming = new Set(files);
  const gone = new Set<string>();
  for (const from of [found.moved, found.copies].flat().flatMap((each) => each.from)) {
    if (!(await isThere(fileSystem, from))) {
      gone.add(inside(from));
    }
  }
  const sides: Coming = { comes: (file) => coming.has(file), went: (file) => gone.has(file) };
  const pairs = found.moved
    .map(({ from, to }) => ({ from: inside(from), to: inside(to) }))
    .filter(({ from, to }) => sides.comes(to) && sides.went(from));
  const copies = found.copies.map(({ oid, from, to }) => ({
    oid,
    from: from.map(inside),
    to: to.map(inside),
  }));
  const alike = new Set(found.alike.map(({ to }) => inside(to)));
  const result: MovedInto = {
    pairs,
    moved: [],
    leftOut: new Map(),
    warnings: found.tooLarge.map(tooLargeLine),
  };
  if (pairs.length === 0 && copies.length === 0) {
    return result;
  }
  const held = await heldPaths(model, field);
  const sure: FileMove[] = [];
  for (const { from, to } of heldMoves(held, pairs)) {
    const answer = alike.has(to) ? await askedMove({ from, to }, input, answers) : 'moved';
    if (answer === 'moved') {
      sure.push({ from, to });
    } else if (answer === 'unsure') {
      result.leftOut.set(to, unsureLine({ from: [from], to }, 'moved and changed', input));
    }
  }
  for (const same of heldCopies(held, sides, copies)) {
    const settled = await pickedCopies(same, root, givenFixes([], input, answers));
    sure.push(...settled.moved);
    result.pairs.push(...settled.moved);
    for (const unsure of settled.unsure) {
      result.leftOut.set(unsure.to, unsureLine(unsure, 'moved', input));
    }
  }
  for (const move of heldMoves(held, sure)) {
    const why = await followMove(model, field, move);
    if (why === undefined) {
      result.moved.push(move);
    } else {
      result.leftOut.set(move.to, why);
    }
  }
  result.moved.push(...followFolders(model, field, held, result.moved));
  return result;
}
