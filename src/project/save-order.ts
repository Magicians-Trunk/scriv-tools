/**
 * The order of a save's steps, so that a save cut short never leaves a binder that points at a
 * file that is not there, and a removal never takes a file that a write made.
 */
import { inAnyCase } from './in-any-case.ts';
import { isProjectFile } from './project-names.ts';

/**
 * A save's files in the order to write them: a project's `.scrivx` last, after every file its
 * binder points at, so that a save cut short never leaves a binder that points at a file that it
 * did not write yet. The rest keep their order.
 *
 * @param files - Each file to write, by its path, with what goes with it.
 * @returns The same files, each `.scrivx` after the others.
 */
export function scrivxLast<File extends readonly [string, unknown]>(files: Iterable<File>): File[] {
  const all = [...files];
  return [
    ...all.filter(([file]) => !isProjectFile(file)),
    ...all.filter(([file]) => isProjectFile(file)),
  ];
}

/** A save's step that removes a file. */
const removal = (file: string): [string, undefined] => [file, undefined];

/**
 * A save's steps in the order to take them, each file by its path with what to write, or with
 * nothing to remove it. The removal of a file whose name differs only in case from a written one
 * goes first: on a disk that keeps no case apart they are one file, and a later removal would
 * remove the new one. The written files come next, each `.scrivx` last (see `scrivxLast`). The other
 * removals come after them, so a save cut short never leaves a binder that points at a file that is
 * not there.
 *
 * @param written - Each file to write, by its path, with what it holds.
 * @param removed - Each file to remove, by its path.
 * @returns Each step, a removal with nothing for what it holds.
 */
export function saveSteps<Content extends string | Uint8Array>(
  written: Iterable<readonly [string, Content]>,
  removed: Iterable<string>,
): [string, Content | undefined][] {
  const writes = scrivxLast(written);
  const all = [...removed];
  const first = all.filter((file) => writes.some(([to]) => inAnyCase(file, to)));
  return [
    ...first.map(removal),
    ...writes.map(([file, content]): [string, Content] => [file, content]),
    ...all.filter((file) => !first.includes(file)).map(removal),
  ];
}
