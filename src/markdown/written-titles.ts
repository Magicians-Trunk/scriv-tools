/**
 * The titles that a second ingest gives back, with their placeholders as the project has them. The
 * uncompile reads a title from the compiled file, where each placeholder has its value. So where the
 * file changed words beside a placeholder, the title keeps the placeholder.
 */
import type { ChangeSet } from '../compile/change-set.ts';
import type { BinderItem } from '../binder/binder-item.ts';
import { filledPieces } from './filled-text.ts';
import type { FilledPiece } from './filled-text.ts';
import { changedParts } from './patched-block.ts';
import type { Part } from './patched-block.ts';

/** A piece of a compiled text, with where it stands in it. */
interface PlacedPiece extends FilledPiece {
  from: number;
  to: number;
}

/** Each piece of a compiled text, with where its compiled text stands. */
function placed(pieces: readonly FilledPiece[]): PlacedPiece[] {
  let at = 0;
  return pieces.map((piece) => {
    const from = at;
    at += (piece.value ?? piece.text).length;
    return { ...piece, from, to: at };
  });
}

/** The text of a part of the compiled text, with each placeholder as written. None where one is cut. */
function writtenPart(pieces: readonly PlacedPiece[], [start, end]: Part): string | undefined {
  let text = '';
  for (const { text: own, value, from, to } of pieces) {
    if (value === undefined) {
      text += own.slice(Math.max(start - from, 0), Math.max(Math.min(end, to) - from, 0));
    } else if (start <= from && to <= end) {
      text += own;
    } else if (from < end && start < to) {
      return undefined;
    }
  }
  return text;
}

/**
 * A title with the words that its compiled text changed in it, and each placeholder whose value
 * did not change as written. None where the change takes in part of a value, or the title has no
 * placeholder.
 *
 * @param title - The title, as the project has it.
 * @param compiled - The title as the compile wrote it.
 * @param now - The title as the file has it.
 */
export function writtenTitle(title: string, compiled: string, now: string): string | undefined {
  const pieces = filledPieces(title, compiled);
  if (!pieces) {
    return undefined;
  }
  const { cut, put } = changedParts(compiled, now);
  const all = placed(pieces);
  // A value with no text where the change starts or ends could stand on either side of it.
  if (all.some(({ value, from }) => value === '' && (from === cut[0] || from === cut[1]))) {
    return undefined;
  }
  const before = writtenPart(all, [0, cut[0]]);
  const after = writtenPart(all, [cut[1], compiled.length]);
  if (before === undefined || after === undefined) {
    return undefined;
  }
  const inside = all.some(
    ({ value, from, to }) => value !== undefined && cut[0] < to && from < cut[1],
  );
  return inside ? undefined : before + now.slice(...put) + after;
}

/**
 * The change set with each title as the project writes it, where the item's title has a
 * placeholder and the file changed only words beside it.
 *
 * @param set - The change set.
 * @param items - The items of the project, by their IDs.
 * @param titles - Each title as the compile wrote it, by its item's ID.
 */
export function withWrittenTitles(
  set: ChangeSet,
  items: ReadonlyMap<string, Pick<BinderItem, 'title'>>,
  titles: ReadonlyMap<string, string>,
): ChangeSet {
  return {
    ...set,
    items: set.items.map((back) => {
      const title = items.get(back.item)?.title;
      const compiled = titles.get(back.item);
      const now = back.title?.title;
      const written =
        title !== undefined && compiled !== undefined && now !== undefined && !back.title?.conflict
          ? writtenTitle(title, compiled, now)
          : undefined;
      return written === undefined ? back : { ...back, title: { title: written } };
    }),
  };
}
