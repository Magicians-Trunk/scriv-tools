/** How far a call got, as it goes through the items of a project or the files of a folder. */

/** What hears how far a search, the plan of a replace, a classification or an ingest got. */
export interface LookedThrough {
  /**
   * Called after each item or file that the call looked through, in order, and so never where there is
   * none to look through. It changes nothing of what the call gives, and one that throws
   * stops nothing.
   *
   * @param looked - How many items the call looked through so far.
   * @param items - How many it looks through in all.
   */
  onLooked?: (looked: number, items: number) => void;
}

/**
 * Goes through items one after another, and says after each how far it got.
 *
 * @param items - The items.
 * @param onLooked - What hears how far it got, if anything.
 * @yields Each item, in order.
 */
export function* lookingThrough<Item>(
  items: readonly Item[],
  onLooked: LookedThrough['onLooked'],
): Generator<Item, void> {
  for (const [at, item] of items.entries()) {
    yield item;
    try {
      onLooked?.(at + 1, items.length);
    } catch {
      // What hears of the progress has no part in the call.
    }
  }
}
