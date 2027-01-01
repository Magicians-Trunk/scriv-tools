/** The items that hold the halves of the moves in what a bring-in makes. */
import { mayShareMove, movingPhrases } from '../compile/change-moves.ts';
import { namedChanges } from './changed-files.ts';
import type { ChangedFile, LookChanges } from './changed-files.ts';
import { fileKey } from './left-changes.ts';
import { comingIn } from './tied-changes.ts';

/** The binder IDs of two items that a move is between. They are one ID for a move inside an item. */
export type ItemsOfMove = [string, string];

/**
 * The items that share a move, each pair once: the one that a new item takes text from, and those of two
 * changes that some words may have moved between.
 *
 * @param found - The changes that come in.
 * @param files - The files of them, as a look gives them.
 */
export function sharedMoves(
  found: Pick<LookChanges, 'from' | 'set' | 'fixes' | 'report'>,
  files: readonly ChangedFile[],
): ItemsOfMove[] {
  const { set, fixes, from } = found;
  const pairs = new Map<string, ItemsOfMove>();
  const put = (one: string, other: string) => {
    const pair: ItemsOfMove = one < other ? [one, other] : [other, one];
    pairs.set(pair.join(' '), pair);
  };
  // The new document of a picked fix follows the change set's own, at the place of its tie.
  const documents = [...set.documents, ...set.ties.map(({ replace }) => replace.document)];
  for (const { item, takesFrom } of set.documents) {
    if (takesFrom !== undefined) {
      put(item.id, takesFrom);
    }
  }
  for (const [tie] of [...fixes].filter(([, fix]) => fix === 'replace')) {
    const { trash, document } = set.ties[tie]!.replace;
    put(trash, document.item.id);
  }
  const items = new Map<string, string[]>();
  for (const { key, change, blocks } of namedChanges(found)) {
    const made = blocks.flatMap(({ document }) =>
      document === undefined ? [] : [documents[document]!.item.id],
    );
    items.set(key, [...new Set([...made, ...(change.item === undefined ? [] : [change.item])])]);
  }
  for (const { file, items: own } of [...set.newFiles, ...set.gone]) {
    items.set(fileKey(from.given.output, file), own);
  }
  const moving = comingIn(files).map((each) => ({
    items: items.get(each.key) ?? [],
    ...movingPhrases(each),
  }));
  for (const [at, one] of moving.entries()) {
    for (const other of moving.slice(at).filter((each) => mayShareMove(one, each))) {
      one.items.forEach((item) => other.items.forEach((to) => put(item, to)));
    }
  }
  return [...pairs.values()];
}
