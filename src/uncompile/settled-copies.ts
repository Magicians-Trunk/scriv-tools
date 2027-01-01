/**
 * The compiled files that moved and that hold the same bytes as another, so that nothing on the
 * disk tells which one moved where. The project tells it, once an uncompile took the move in. Else
 * the person picks.
 */
import * as path from 'pathe';
import { compileFiles } from '../compile/compile-files.ts';
import { copyChoice } from '../compile/copy-choice.ts';
import type { FixAnswer, FixChoice, OfferedChoice } from '../compile/fix-choice.ts';
import { FixPickError } from '../compile/fix-picks.ts';
import type { FixPicks } from '../compile/fix-picks.ts';
import { targetFileField } from '../compile/target-file.ts';
import type { UncompileInput } from '../compile/uncompile-input.ts';
import type { UncompileOptions } from '../compile/uncompile.ts';
import type { FileCopies, FileMove, UnsureFile } from '../git/file-likeness.ts';
import { isMarkdownFile } from '../markdown/markdown-files.ts';
import type { ScrivenerModel } from '../project/model.ts';

/** The answers about files with the same bytes. */
export interface SettledCopies {
  /** Each file that the person says moved. */
  moved: FileMove[];
  /** Each new file that stays out. */
  unsure: UnsureFile[];
  /** Each new file that the person says is none of the files that went. */
  fresh: string[];
  /** The choice of each file that stays out. */
  open: FixChoice[];
  /** Each choice that came up, also one with a fix. */
  offered: OfferedChoice[];
}

/**
 * Which file each new file is, of the files that went with the same bytes. Each file that went is
 * one new file at most. Once each one has its new file, the new files that are left are new. The
 * fixes that `given` has go first, so their order says nothing. `pick` then gives a fix of each file
 * that is left.
 *
 * @param output - The folder that the files are in.
 * @throws {@link FixPickError} Where two of the given fixes take the same file.
 */
export async function pickedCopies(
  { oid, from, to }: FileCopies,
  output: string,
  { given, pick }: Pick<FixPicks, 'given' | 'pick'>,
): Promise<SettledCopies> {
  const settled: SettledCopies = { moved: [], unsure: [], fresh: [], open: [], offered: [] };
  let left = from;
  const take = (file: string, answer: FixAnswer) => {
    if (answer.says !== 'moved') {
      settled.fresh.push(file);
      return;
    }
    const { from: went } = answer.move;
    if (!left.includes(went)) {
      const other = settled.moved.find((move) => move.from === went)!;
      throw new FixPickError({ kind: 'same-file', files: [other.to, file], went });
    }
    settled.moved.push(answer.move);
    left = left.filter((each) => each !== went);
  };
  const waiting: string[] = [];
  for (const file of to) {
    const choice = copyChoice(output, file, { oid, from }, to.length > 1);
    const fix = given(choice);
    if (fix === undefined) {
      waiting.push(file);
    } else {
      settled.offered.push({ choice });
      take(file, fix.answer);
    }
  }
  for (const file of waiting) {
    if (left.length === 0) {
      break;
    }
    const choice = copyChoice(output, file, { oid, from: left }, to.length > 1);
    settled.offered.push({ choice });
    const fix = await pick(choice);
    if (fix === undefined) {
      settled.unsure.push({ to: file, from: left });
      settled.open.push(choice);
    } else {
      take(file, fix.answer);
    }
  }
  return settled;
}

/** The IDs of the items of each file that a compile to many files writes, by the file's path. */
export async function itemsByFile(
  model: ScrivenerModel,
  field: string,
  output: string,
  options: UncompileOptions,
): Promise<Map<string, Set<string>>> {
  const { files } = await compileFiles(model, field, options);
  return new Map(
    files.map(({ name, items }) => [path.join(output, name), new Set(items.map(({ id }) => id))]),
  );
}

/** The moves that the project holds: the items of a file that went now compile to a new file. */
const takenMoves = (
  { from, to }: Pick<FileCopies, 'from' | 'to'>,
  was: ReadonlyMap<string, Set<string>>,
  now: ReadonlyMap<string, Set<string>>,
): FileMove[] =>
  from.flatMap((old) => {
    const items = [...was.get(old)!];
    const file = to.find((each) => items.some((id) => now.get(each)?.has(id)));
    return file === undefined ? [] : [{ from: old, to: file }];
  });

/**
 * Which file is which, of the compiled files that moved with the same bytes as another.
 *
 * @param input - The project as committed, the project now, and the folder that the compile writes.
 * @param copies - The files with the same bytes, as `movedFiles` gives them.
 * @param options - The compile's options.
 * @param fixes - Gives the fix of each choice.
 */
export async function settledCopies(
  { committed, project, output }: Pick<UncompileInput, 'committed' | 'project' | 'output'>,
  copies: readonly FileCopies[],
  options: UncompileOptions,
  fixes: Pick<FixPicks, 'given' | 'pick'>,
): Promise<SettledCopies> {
  const field = targetFileField(committed.project);
  const result: SettledCopies = { moved: [], unsure: [], fresh: [], open: [], offered: [] };
  if (copies.length === 0 || field === undefined) {
    return result;
  }
  const was = await itemsByFile(committed, field, output, options);
  const now = await itemsByFile(project, field, output, options);
  for (const { oid, from, to } of copies) {
    const compiled = {
      oid,
      from: from.filter((file) => was.has(file)),
      to: to.filter(isMarkdownFile),
    };
    result.moved.push(...takenMoves(compiled, was, now));
    const settled = await pickedCopies(
      {
        oid,
        from: compiled.from.filter((file) => now.has(file)),
        to: compiled.to.filter((file) => !now.has(file)),
      },
      output,
      fixes,
    );
    result.moved.push(...settled.moved);
    result.unsure.push(...settled.unsure);
    result.fresh.push(...settled.fresh);
    result.open.push(...settled.open);
    result.offered.push(...settled.offered);
  }
  return result;
}
