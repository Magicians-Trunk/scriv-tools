/**
 * The compiled files that moved or went since the last commit, as the uncompile's change set gives
 * them: the TargetFile that each item of a moved file takes, and what becomes of a file that went.
 */
import type { ScrivenerModel } from '../project/model.ts';
import { indexBinder } from '../project/project.ts';
import { valueFor } from './target-file.ts';
import type { GoneFile, MovedItem } from './change-set.ts';

/**
 * A compiled file that went, with the items that the project now compiles to it. In a compile to
 * many files they move to the Trash, unless a new file in the output folder may be it, as `mayBe`
 * says. The one file of a compile to one file that went is a change to the compile's output, which
 * cannot map back.
 */
export function goneFile(
  file: string,
  items: string[],
  field: string | undefined,
  mayBe: boolean,
): GoneFile {
  if (field === undefined) {
    return { file, items, noMapBack: [{ reason: 'output-gone' }] };
  }
  return mayBe ? { file, items, noMapBack: [{ reason: 'file-gone' }] } : { file, items };
}

/** Each item of a moved file, with the TargetFile that gives it the file's new path. */
export async function movedItems(
  project: ScrivenerModel,
  field: string,
  items: string[],
  to: string,
): Promise<MovedItem[]> {
  const { byId } = indexBinder(project.project.binder);
  const moved: MovedItem[] = [];
  for (const id of items) {
    const item = byId.get(id)!;
    const value = item.metadata?.custom[field];
    const targetFile = await valueFor(value, to, item, project.documents.promises);
    moved.push(
      targetFile === undefined
        ? { item: id, noMapBack: [{ reason: 'folder-target', value: value! }] }
        : { item: id, targetFile },
    );
  }
  return moved;
}
