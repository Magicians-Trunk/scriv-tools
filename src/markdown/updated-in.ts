/** The files that an ingest takes into items that the project had. */
import * as path from 'pathe';
import type { ChangeSet } from '../compile/change-set.ts';
import { driftReport } from '../compile/drift-report.ts';
import { TABLE_END } from '../compile/table-end.ts';
import { renumberedItems } from '../compile/list-numbers.ts';
import { updatedFiles } from '../compile/updated-files.ts';
import type { UpdatedFile } from '../compile/updated-files.ts';
import type { HeldFiles } from './held-files.ts';

/** The files that changed items that the project had, a file whose front matter or raw markup alone changed too. */
export function updatedIn(
  set: ChangeSet | undefined,
  changed: readonly { file: string; item: string }[],
  root: string,
): UpdatedFile[] {
  const updated = set === undefined ? [] : updatedFiles(driftReport(set));
  const byFile = new Map(
    updated.map((each) => [path.relative(root, each.file), each.items] as const),
  );
  for (const { file, item } of changed) {
    byFile.set(file, [...new Set([...(byFile.get(file) ?? []), item])]);
  }
  const partly = new Set(
    updated.filter(({ isWhole }) => !isWhole).map(({ file }) => path.relative(root, file)),
  );
  return [...byFile].map(([file, items]) => ({ file, items, isWhole: !partly.has(file) }));
}

/**
 * The files that items already hold and whose text is in the project as a whole, by their paths from the
 * folder: each with no change, and each whose every change came in.
 *
 * @param set - The changes that came in, without those that a guard took out.
 * @param updated - What `updatedIn` gives of it.
 */
export function heldWhole(
  { read, changed, leftIn }: Pick<HeldFiles, 'read' | 'changed' | 'leftIn'>,
  set: ChangeSet | undefined,
  updated: readonly UpdatedFile[],
  root: string,
): string[] {
  const edits = set === undefined ? [] : [...set.items, ...set.documents];
  const taken = new Set(edits.map(({ file }) => file));
  const whole = new Set(updated.flatMap(({ file, isWhole }) => (isWhole ? [file] : [])));
  return [...read.keys()].flatMap((full) => {
    const file = path.relative(root, full);
    const isIn = !changed.has(full) || (taken.has(full) && whole.has(file));
    return isIn && !leftIn.has(file) ? [file] : [];
  });
}

/** The changes of a change set to one file, and the file. */
type ChangedFile = ChangeSet['files'][number];

/** The numbers that the items of a file's lists lose as its changes come in with those of the compile. */
function renumberedIn(
  { texts, changed }: Pick<HeldFiles, 'texts' | 'changed'>,
  { file, changes }: ChangedFile,
): string[] {
  const places = changes.flatMap(({ now, noMapBack }) =>
    now === undefined || noMapBack !== undefined ? [] : [now],
  );
  return renumberedItems(texts.get(file)!, changed.get(file)!, places);
}

/** What the project holds otherwise than a file whose change comes in, each with the file's path. */
export const heldOtherwise = (
  held: Pick<HeldFiles, 'texts' | 'changed'>,
  set: ChangeSet | undefined,
  root: string,
): string[] =>
  (set?.files ?? []).flatMap((each) => {
    // The lines on the empty lines of a file name those after a table.
    const lines = each.changes
      .flatMap(({ otherwise = [] }) => otherwise)
      .filter((line) => line !== TABLE_END);
    return [...new Set([...lines, ...renumberedIn(held, each)])].map(
      (line) => `${path.relative(root, each.file)}: ${line}`,
    );
  });
