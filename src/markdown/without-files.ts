/** The change set that is left where a guard takes out the changes to some files. */
import type { ChangeSet } from '../compile/change-set.ts';

/** The change set without the changes to some files, where each change still names its new document. */
export function withoutFiles(set: ChangeSet, refused: ReadonlySet<string>): ChangeSet {
  const stays = ({ file }: { file: string }) => !refused.has(file);
  const places = new Map(
    [...set.documents.entries()]
      .filter(([, each]) => stays(each))
      .map(([was], now) => [was, now] as const),
  );
  return {
    ...set,
    files: set.files.map(({ file, changes }) => ({
      file,
      changes: changes.flatMap((change) => {
        const { document } = change;
        if (document === undefined) {
          return [change];
        }
        return places.has(document) ? [{ ...change, document: places.get(document)! }] : [];
      }),
    })),
    items: set.items.filter(stays),
    documents: set.documents.filter(stays),
  };
}
