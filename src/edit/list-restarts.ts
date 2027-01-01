/** Items that come to start a numbered list, as the items before them leave it. */
import type { ListShape } from './edit-lists.ts';

/** What of a paragraph says which list it is in. */
interface Listed {
  list?: ListShape;
}

/** The item that each item's list starts with at its level, which can be the item itself. */
function firstItems<Item extends Listed>(paragraphs: readonly Item[]): Map<Item, Item> {
  const firsts = new Map<Item, Item>();
  let open: Item[] = [];
  for (const paragraph of paragraphs) {
    const { list } = paragraph;
    if (!list) {
      open = [];
      continue;
    }
    const last = open[list.level];
    const goesOn = last?.list!.ordered === list.ordered && list.start === undefined;
    const first = goesOn ? last : paragraph;
    open = open.slice(0, list.level);
    open[list.level] = first;
    firsts.set(paragraph, first);
  }
  return firsts;
}

/**
 * Tells whether an item comes to start a list from 1, whose list started at another number. The item
 * says no number before or after, so its list alone would give it the old one.
 *
 * @param before - The paragraphs before a change.
 * @param after - The paragraphs after it.
 */
export function listRestarts<Was extends Listed, Now extends Listed>(
  before: readonly Was[],
  after: readonly Now[],
): (was: Was, now: Now) => boolean {
  const [firstWas, firstNow] = [firstItems(before), firstItems(after)];
  return (was, now) => {
    const first = firstWas.get(was);
    return (
      first !== undefined &&
      first !== was &&
      first.list!.start !== undefined &&
      now.list?.ordered === true &&
      now.list.start === undefined &&
      firstNow.get(now) === now
    );
  };
}
