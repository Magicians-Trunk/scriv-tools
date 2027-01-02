/**
 * The line breaks that a list style writes inside a list, or after one, where the file has none. Such a
 * style ends each run of its items in a line break. So where a change parts the run, or puts the list
 * right before text that is set apart already, no item of the list takes a style. Their own spaces
 * then write the empty lines of the file.
 */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import type { TextSizes } from '../edit/text-sizes.ts';
import { spaceOfLines } from '../document/paragraph-spacing.ts';
import type { StyleRoles } from '../markdown/style-mapping.ts';
import type { CompileFormat } from './compile-format.ts';
import { lastBreaks, wantedAt } from './file-gaps.ts';
import type { Gaps } from './file-gaps.ts';
import type { SpacedAt } from './paragraph-joins.ts';

/** The list styles of a project. */
type ListRoles = Pick<StyleRoles, 'bullet' | 'numbered'>;

/** An item of a list outside a table, by its place. */
interface Item {
  at: number;
  paragraph: WrittenParagraph;
}

/** The items of each list: those side by side, outside a table. */
function listsIn(paragraphs: readonly WrittenParagraph[]): Item[][] {
  const lists: Item[][] = [[]];
  for (const [at, paragraph] of paragraphs.entries()) {
    if (paragraph.list === undefined || paragraph.cell !== undefined) {
      lists.push([]);
    } else {
      lists.at(-1)!.push({ at, paragraph });
    }
  }
  return lists.filter(({ length }) => length > 0);
}

/** Whether two items side by side are of one list in Markdown, which says whether a line parts them. */
const isOneList = ({ list: one }: WrittenParagraph, { list: next }: WrittenParagraph): boolean =>
  one!.ordered === next!.ordered && one!.level === next!.level;

/** Whether an item is in no style, or in one of the list styles of the project. */
const isUsual = ({ paragraph: { style } }: Item, { bullet, numbered }: ListRoles): boolean =>
  style === undefined || style === bullet || style === numbered;

/**
 * An item's paragraphs, where each list whose style writes an empty line that the file does not have
 * is in no style.
 *
 * @param paragraphs - The item's paragraphs, with those that came.
 * @param gaps - The empty lines that the file has beside those that came.
 * @param roles - Which style means what.
 * @param spacedAt - The empty lines that the compile writes for the space of each paragraph.
 * @param styles - The styles of the compile format.
 * @param sizes - The size of each paragraph's text.
 * @param endedIn - How many empty lines the last paragraph of the item wrote before the change.
 * @returns The same paragraphs where nothing changes.
 */
export function withListLines(
  paragraphs: WrittenParagraph[],
  gaps: Gaps,
  roles: StyleRoles,
  spacedAt: SpacedAt,
  styles: CompileFormat['styles'],
  sizes: TextSizes,
  endedIn: number,
): WrittenParagraph[] {
  const wantedAtEnd = (above: number) =>
    above === paragraphs.length - 1
      ? wantedAt(
          { above, below: undefined, empties: [] },
          paragraphs,
          gaps,
          roles,
          spacedAt,
          endedIn,
        )
      : undefined;
  const plain = new Map<number, WrittenParagraph>();
  for (const items of listsIn(paragraphs)) {
    const lines = items.map(({ at, paragraph }, nth) => {
      const next = items[nth + 1]?.paragraph;
      const isEnd = next === undefined || next.style !== paragraph.style;
      const byStyle = isEnd ? lastBreaks(styles.get(paragraph.style ?? '')?.suffix ?? '') : 0;
      const written = byStyle + spacedAt(at).after;
      const wanted =
        next === undefined
          ? wantedAtEnd(at)
          : (gaps.get(paragraph)?.after ??
            gaps.get(next)?.before ??
            (isOneList(paragraph, next) && paragraph.spaceAfter === 0 ? 0 : undefined));
      return { lines: wanted ?? written, isMore: byStyle > 0 && written > (wanted ?? written) };
    });
    if (!lines.some(({ isMore }) => isMore) || !items.every((item) => isUsual(item, roles))) {
      continue;
    }
    for (const [nth, { at, paragraph }] of items.entries()) {
      const { style: _, ...own } = paragraph;
      const spaceAfter = spaceOfLines(lines[nth]!.lines, sizes(undefined, own));
      plain.set(at, { ...own, spaceBefore: 0, spaceAfter });
    }
  }
  return plain.size === 0
    ? paragraphs
    : paragraphs.map((paragraph, at) => plain.get(at) ?? paragraph);
}
