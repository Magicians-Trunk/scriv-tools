/** The words of list items that a project can't hold, so that each such item stands apart from its list. */
import type { List } from 'mdast';
import type { Notes } from './markdown-tree.ts';
import { meaningLoss } from './meaning-kept.ts';
import type { MeaningReading } from './meaning-kept.ts';
import { isPlaced } from './placed-blocks.ts';
import { noPlaceReason } from './raw-reasons.ts';
import type { RawReason } from './raw-reasons.ts';
import type { LostWords } from './split-lists.ts';
import { spanOf } from './typed-places.ts';
import type { FoundConstruct } from './classify-constructs.ts';

/** What a project can't hold of the words of a list's items, by where each starts in the body. */
export function lostWords(
  { children }: List,
  meaning: MeaningReading,
  notes: Notes,
): [number, RawReason][] {
  return children.flatMap((item) =>
    item.children.flatMap((child, at): [number, RawReason][] => {
      if (child.type === 'list') {
        return lostWords(child, meaning, notes);
      }
      const why = isPlaced(child, notes, meaning.typed)
        ? meaningLoss(child, meaning)
        : noPlaceReason(child);
      return why === undefined ? [] : [[spanOf(at === 0 ? item : child).start, why]];
    }),
  );
}

/** What a project can't hold of the words of list items, with what a read of the file found more. */
export function moreLost(
  found: readonly Pick<FoundConstruct, 'lost'>[],
  lost: LostWords,
): LostWords | undefined {
  const more = found
    .flatMap((each) => [...(each.lost ?? [])])
    .filter(([start]) => !lost.has(start));
  return more.length === 0 ? undefined : new Map([...lost, ...more]);
}
