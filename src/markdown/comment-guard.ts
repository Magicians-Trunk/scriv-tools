/**
 * The check that a second ingest loses no comment and holds none twice. A comment goes with its words
 * from one file to another. So where the changes of one of the two stay out, those of the other do.
 */
import * as path from 'pathe';
import type { ChangeSet } from '../compile/change-set.ts';
import { noteKind } from '../compile/reason-text.ts';

/** The files whose changes a change set brings in. */
const filesIn = ({ items, documents }: ChangeSet) =>
  new Set([...items, ...documents].map(({ file }) => file));

/**
 * A change set without the changes of each file that shares a comment's move with a file whose
 * changes stay out, and why.
 *
 * @param all - The change set, as the uncompile gives it.
 * @param set - The change set, without the files that the other checks left out.
 * @param root - The folder that the paths of the files start from.
 */
export function keepingComments(
  all: ChangeSet,
  set: ChangeSet,
  root: string,
): { set: ChangeSet; left: string[] } {
  const { commentMoves = [], commentsOut = [] } = all;
  const kept = filesIn(set);
  const out = new Set([...filesIn(all)].filter((file) => !kept.has(file)));
  const fresh = new Set(set.newFiles.map(({ file }) => file));
  const left: string[] = [];
  const named = (file: string) => path.relative(root, file);
  // A set gives each file that comes in while the loop runs.
  for (const file of out) {
    for (const move of commentMoves.filter(({ from, to }) => from === file || to === file)) {
      const { from, to } = move;
      const other = from === file ? to : from;
      const what = `the ${noteKind(move)} "${move.comment}"`;
      if (fresh.has(other)) {
        left.push(
          `${named(other)}: it comes in without ${what}, which stays in ${named(file)}, since the changes of ${named(file)} stay out.`,
        );
      } else if (!out.has(other)) {
        out.add(other);
        left.push(
          `${named(other)}: its changes stay out, since ${what} goes with its words from ${named(from)} to ${named(to)}, and the changes of ${named(file)} stay out.`,
        );
      }
    }
  }
  const stays = ({ file }: { file: string }) => !out.has(file);
  const items = set.items.filter(stays);
  const stay = new Set(items.map(({ item }) => item));
  return {
    set: {
      ...set,
      items,
      documents: set.documents.filter(stays),
      commentsOut: commentsOut.filter(({ item }) => stay.has(item)),
      commentMoves: commentMoves.filter(({ from, to }) => !out.has(from) && !out.has(to)),
      newFiles: set.newFiles.filter((each) =>
        commentMoves.every(({ from, to }) => to !== each.file || !out.has(from)),
      ),
    },
    left,
  };
}
