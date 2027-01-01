/**
 * Lists whose items would be in more than one run of a list style. An inner item takes no list style,
 * since a compile writes one in such a style with no indent. A format can end each run of a list style
 * with a line break, which then stands between the items. So no item of such a list takes one, as an
 * ingest gives it.
 */
import { alignParagraphs } from '../compare/align.ts';
import type { DocumentText } from '../document/document.ts';
import { DEFAULT_SIZE, spaceOfLines } from '../document/paragraph-spacing.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';
import { firstText } from './edit-pieces.ts';
import type { ReadParagraph } from './edit-pieces.ts';
import type { WrittenParagraph } from './paragraph-edits.ts';

/** The styles that a project gives its lists. */
export type ListStyles = Pick<StyleRoles, 'bullet' | 'numbered'>;

/** A paragraph's style and the list that it is in. */
type Item = Pick<WrittenParagraph, 'style' | 'list' | 'cell' | 'text'>;

/** Whether an item is in a list style of the project. */
const isInListStyle = ({ style }: Item, { bullet, numbered }: ListStyles): boolean =>
  style !== undefined && (style === bullet || style === numbered);

/**
 * The places of the items of each list outside a table: those side by side, up to an outer item of the
 * other kind, which starts a list of its own.
 */
function listsIn(paragraphs: readonly Item[]): number[][] {
  const lists: number[][] = [[]];
  let isOrdered: boolean | undefined;
  for (const [at, { list, cell }] of paragraphs.entries()) {
    if (!list || cell) {
      lists.push([]);
      isOrdered = undefined;
      continue;
    }
    if (list.level === 0) {
      if (isOrdered !== undefined && list.ordered !== isOrdered) {
        lists.push([]);
      }
      isOrdered = list.ordered;
    }
    lists.at(-1)!.push(at);
  }
  return lists.filter(({ length }) => length > 0);
}

/** Whether a list has items in a list style, and inner items in no style. */
const hasTwoLooks = (items: readonly Item[], styles: ListStyles): boolean =>
  items.some((item) => isInListStyle(item, styles)) &&
  items.some(({ list, style }) => list!.level > 0 && style === undefined);

/** What a paragraph reads. */
const wordsOf = ({ text }: Item): string => text.map((piece) => piece.text).join('');

/**
 * The place that each paragraph had before an edit, for one that was there. A paragraph whose words
 * change is the one that stood at its place, between those that read the same.
 */
function placesBefore(before: readonly Item[], after: readonly Item[]): Map<number, number> {
  const places = new Map<number, number>();
  let [was, now] = [0, 0];
  const pair = (wasEnd: number, nowEnd: number) => {
    for (; was < wasEnd && now < nowEnd; was += 1, now += 1) {
      places.set(now, was);
    }
    [was, now] = [wasEnd, nowEnd];
  };
  for (const line of alignParagraphs(before.map(wordsOf), after.map(wordsOf))) {
    if (line.was !== undefined && line.now !== undefined) {
      pair(line.was, line.now);
      pair(line.was + 1, line.now + 1);
    }
  }
  pair(before.length, after.length);
  return places;
}

/**
 * Whether an edit gives a list two looks, so that `listsInOneLook` would change the paragraphs.
 *
 * @param paragraphs - The paragraphs as the edit has them.
 * @param styles - The list styles of the project.
 */
export const partsLists = (paragraphs: readonly WrittenParagraph[], styles: ListStyles): boolean =>
  listsIn(paragraphs).some((list) =>
    hasTwoLooks(
      list.map((at) => paragraphs[at]!),
      styles,
    ),
  );

/**
 * Paragraphs with each list that an edit gives two looks in no list style. The style writes a line break
 * after its list, which the space of the last item writes then. A list that had two looks before the
 * edit stays as it was.
 *
 * @param document - The document before the edit.
 * @param before - Its paragraphs.
 * @param after - The paragraphs as the edit has them.
 * @param styles - The list styles of the project.
 */
export function listsInOneLook(
  document: DocumentText,
  before: readonly ReadParagraph[],
  after: readonly WrittenParagraph[],
  styles: ListStyles,
): WrittenParagraph[] {
  const written = [...after];
  const twoBefore = new Set(
    listsIn(before)
      .filter((list) =>
        hasTwoLooks(
          list.map((at) => before[at]!),
          styles,
        ),
      )
      .flat(),
  );
  const places = placesBefore(before, after);
  for (const list of listsIn(after)) {
    const items = list.map((at) => after[at]!);
    const olds = list.flatMap((at) => places.get(at) ?? []);
    if (!hasTwoLooks(items, styles) || olds.some((at) => twoBefore.has(at))) {
      continue;
    }
    for (const at of list) {
      if (isInListStyle(after[at]!, styles)) {
        const { style: _, ...plain } = after[at]!;
        written[at] = plain;
      }
    }
    // A list in no style has what ends it already.
    if (olds.every((at) => before[at]!.style !== undefined)) {
      const old = before[olds[0] ?? -1];
      const text = old && firstText(document.paragraphs[old.paragraph]!.content);
      const last = list.at(-1)!;
      const spaceAfter = spaceOfLines(1, text?.format.size ?? DEFAULT_SIZE);
      written[last] = { ...written[last]!, spaceAfter };
    }
  }
  return written;
}
