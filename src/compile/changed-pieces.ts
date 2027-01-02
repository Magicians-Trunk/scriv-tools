/** The changes to one block of a compiled file, piece by piece. */
import { alignWords } from '../compare/align.ts';
import type { WordHunk } from '../compare/align.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import type { BlockChange, BlockPlace } from './compiled-changes.ts';
import { partAt } from './compiled-parts.ts';
import type { BlockPart } from './compiled-parts.ts';
import { marksOf } from '../rtf/mark-index.ts';
import {
  besideLists,
  bordered,
  cameTo,
  inGap,
  moved,
  nowOf,
  ownedIn,
  piecesOf,
  splitBy,
  within,
} from './compiled-pieces.ts';

/**
 * The changes to a block that is there in both texts: one for each piece that its changed words
 * are in, which belongs to the part those words are in, from the first to the last. Each piece
 * keeps its place in the old block and takes its place in the new one. What stands between the
 * cells of a table, such as its alignment row, is of the item whose text the table is.
 */
export function changedPieces(
  compiled: BoundText,
  was: BlockPlace,
  now: BlockPlace,
  before: string,
  after: string,
  isTable: boolean,
): BlockChange[] {
  const relative = <T extends BlockPlace>(place: T): T => ({
    ...place,
    start: place.start - was.start,
    end: place.end - was.start,
  });
  const own = piecesOf(compiled, was).map(relative);
  const owned = ownedIn(compiled, was).map(relative);
  const starts = new Set(
    compiled.marks
      .filter((mark) => (mark.kind === 'list' || mark.kind === 'source') && mark.start < mark.end)
      .map((mark) => mark.start - was.start),
  );
  const aligned = alignWords(before, after);
  const hunks: WordHunk[] = [];
  for (const [at, hunk] of aligned.entries()) {
    const between: [number, number] = [
      hunks.at(-1)?.end ?? 0,
      aligned[at + 1]?.start ?? before.length,
    ];
    hunks.push(
      moved(cameTo(hunk, between, { before, after }, owned), between, before, own, starts),
    );
  }
  const lists = marksOf(compiled).of('list').touching(was).map(relative);
  const pieces = splitBy(bordered(own, hunks, owned), hunks).map((piece) =>
    besideLists(piece, hunks, owned, lists),
  );
  return pieces.flatMap((piece, at): BlockChange[] => {
    const last = at === pieces.length - 1;
    const touched = hunks.filter((hunk) => within(hunk, piece, last));
    if (touched.length === 0) {
      return [];
    }
    const found = partAt(compiled, {
      start: was.start + Math.max(piece.start, touched[0]!.start),
      end: was.start + Math.min(piece.end, touched.at(-1)!.end),
    });
    const part: BlockPart =
      found.kind === 'layout' &&
      piece.owner?.item !== undefined &&
      (isTable || inGap(piece, touched[0]!, owned))
        ? { kind: 'text', item: piece.owner.item }
        : found;
    const start = piece.start === 0 ? 0 : nowOf(hunks, piece.start);
    const end = piece.end === before.length ? after.length : nowOf(hunks, piece.end);
    return [
      {
        part,
        was: { start: was.start + piece.start, end: was.start + piece.end },
        now: { start: now.start + start, end: now.start + end },
      },
    ];
  });
}
