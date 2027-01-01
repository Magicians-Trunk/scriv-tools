/** What a search worked out of each item, for the next search with the same settings to take up. */
import type { DocumentText } from '../document/document.ts';
import type { SearchedText } from './project-search.ts';

/** What an item held where a search looked, and whether that matched. */
export interface Matched {
  /** What the item held in each place that the search looks in. */
  readonly texts: SearchedText[];
  /** Whether the item matches the search. */
  readonly isMatch: boolean;
}

/**
 * Whether a place holds what it held at an earlier search. A date never counts as the same, since the
 * date search syntax counts back from the time of the search.
 */
function isSameText(now: SearchedText, was: SearchedText | undefined): boolean {
  if (now.field !== was?.field || now.text !== was.text) {
    return false;
  }
  if (now.field !== 'CustomMetaData' || was.field !== 'CustomMetaData') {
    return true;
  }
  return now.id === was.id && now.checked === was.checked && now.when === undefined;
}

/**
 * What one search leaves for the next one with the same settings and Look in, so that the next
 * matches only the items whose texts changed. A search of anything else takes a new one.
 */
export class EarlierSearch {
  /** The texts of documents as the search index holds them, but for one that links to an image. */
  readonly indexed = new WeakMap<Pick<DocumentText, 'paragraphs'>, string>();
  readonly #items = new Map<string, Matched>();

  /**
   * Whether an item matches: as it did before, where it holds the same.
   *
   * @param id - The item's ID.
   * @param texts - What the item holds where the search looks.
   * @param matching - Whether texts match the search.
   * @returns Whether it matches, and its texts: those of the earlier search, where they are the same.
   */
  matched(
    id: string,
    texts: SearchedText[],
    matching: (texts: SearchedText[]) => boolean,
  ): Matched {
    const held = this.#items.get(id);
    if (
      held?.texts.length === texts.length &&
      texts.every((each, at) => isSameText(each, held.texts[at]))
    ) {
      return held;
    }
    const fresh = { texts, isMatch: matching(texts) };
    this.#items.set(id, fresh);
    return fresh;
  }
}
