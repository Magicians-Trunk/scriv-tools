/** What the blocks of a list say of its items as paragraphs: the item each joins, and its spacing. */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { spaceOfLines } from '../document/paragraph-spacing.ts';
import { LINE_BREAK } from '../rtf/rich-text.ts';
import type { ParagraphSpace } from '../edit/paragraph-spacing.ts';
import { heldStyle } from './held-styles.ts';
import type { TextBlock } from './markdown-tree.ts';

/**
 * Whether the empty line after a list item in the file sets the item's space. That is so for an item
 * in no style, and for one of a list that has no other item yet.
 */
export const takesSpace = (
  { shape }: TextBlock,
  was: WrittenParagraph | undefined,
  joins: WrittenParagraph | undefined,
  style: string | undefined,
) =>
  shape.kind === 'list' &&
  (style === undefined || (was?.list === undefined && joins === undefined));

/**
 * Whether a list item in no style is new, with no empty line after it and no item of its list before.
 * It says that it has no space, or it would take that of the text near it.
 */
export const isNewTight = (
  { shape, loose }: TextBlock,
  was: WrittenParagraph | undefined,
  joins: WrittenParagraph | undefined,
  style: string | undefined,
) =>
  shape.kind === 'list' &&
  !loose &&
  was === undefined &&
  joins === undefined &&
  style === undefined;

/**
 * The space of a list item, which says whether the compile writes an empty line between
 * the items. The space of the text around the list says nothing of it. `size` is that of its text.
 */
export const itemSpace = ({ loose }: TextBlock, size: number): ParagraphSpace =>
  linesSpace(loose ? 1 : 0, size);

/** The space of a paragraph in text of a size with this many empty lines between it and the next. */
export const linesSpace = (lines: number, size: number): ParagraphSpace => ({
  spaceBefore: 0,
  spaceAfter: spaceOfLines(lines, size),
});

/**
 * The places of the list items in each stretch of blocks with nothing between them. An empty line
 * between a list of bullets and one of numbers ends the stretch.
 */
export function listRuns(blocks: readonly TextBlock[]): number[][] {
  const runs: number[][] = [[]];
  for (const [at, { shape, endsList }] of blocks.entries()) {
    if (shape.kind === 'list') {
      runs.at(-1)!.push(at);
    }
    if (shape.kind !== 'list' || endsList) {
      runs.push([]);
    }
  }
  return runs;
}

/**
 * Whether an item gets its first paragraph after its words, or a mark of the other kind with one, with an
 * empty line before the next item.
 */
const isParagraphNew = (
  { atoms, loose, shape }: TextBlock,
  was: WrittenParagraph | undefined,
): boolean =>
  loose === true &&
  atoms.some(({ line }) => line === true) &&
  !(
    was?.text.some(({ text }) => text.includes(LINE_BREAK)) === true &&
    shape.kind === 'list' &&
    was.list?.ordered === shape.ordered
  );

/** Whether a block is one that a list item holds. */
const isHeld = (block: TextBlock | undefined): boolean =>
  block !== undefined &&
  (heldStyle(block.style) !== undefined ||
    ('inList' in block.shape && block.shape.inList !== undefined));

/**
 * Whether an item comes beside another with an empty line between the two, in a list whose items hold
 * blocks, or where a block went from between them. Markdown sets the items of such a list apart already.
 */
function isApart(
  blocks: readonly TextBlock[],
  run: readonly number[],
  was: (at: number) => WrittenParagraph | undefined,
  losesBetween: (at: number) => boolean,
): boolean {
  const holds = isHeld(blocks[run[0]! - 1]) || isHeld(blocks[run.at(-1)! + 1]);
  return run.slice(1).some((at) => {
    const [one, next] = [was(at - 1), was(at)];
    const loose = blocks[at - 1]!.loose === true;
    if (one === undefined || next === undefined) {
      return loose && holds;
    }
    return losesBetween(at) && (loose || one.style !== next.style);
  });
}

/** Whether a new list has an empty line after some of its items alone, as two lists in a row have. */
const isNewInParts = (
  blocks: readonly TextBlock[],
  run: readonly number[],
  was: (at: number) => WrittenParagraph | undefined,
): boolean =>
  run.every((at) => was(at)?.list === undefined) &&
  new Set(run.map((at) => blocks[at]!.loose === true)).size > 1;

/** Whether a paragraph is an inner item of a list in a style, which it keeps. */
const isStyledInner = (from: WrittenParagraph | undefined): boolean =>
  from?.style !== undefined && from.list !== undefined && from.list.level > 0;

/**
 * The blocks, where each item of a list that has both bullets and numbers takes no style, for a format
 * whose list styles end their list. So does each item of a list with inner items, since those take
 * none, unless an inner item was in a style before. So does each item of a list whose items an empty
 * line comes to part, since the items of a style have no such line between them, and each item of a new
 * list with such a line in a part of it. An item that was in no
 * style stays as it was, and so does one whose
 * text gives it a style.
 *
 * @param blocks - The blocks.
 * @param before - The paragraphs that the blocks came from.
 * @param pairs - The place in them that each block came from, if any.
 */
export function unstyledMixes(
  blocks: readonly TextBlock[],
  before: readonly WrittenParagraph[],
  pairs: ReadonlyMap<number, number>,
): TextBlock[] {
  const was = (at: number) => before[pairs.get(at) ?? -1];
  const losesBetween = (at: number) =>
    before.slice(pairs.get(at - 1)! + 1, pairs.get(at)).some(({ text }) => text.length > 0);
  const isNumbered = (at: number) => {
    const { shape } = blocks[at]!;
    return shape.kind === 'list' && shape.ordered;
  };
  const takesNone = (at: number) => {
    const from = was(at);
    const stays = from?.list?.ordered === isNumbered(at) && from.style === undefined;
    return blocks[at]!.style === undefined && !stays;
  };
  const isInner = (at: number) => {
    const { shape } = blocks[at]!;
    return shape.kind === 'list' && shape.level > 0;
  };
  const partsItsLook = (run: number[]) => {
    const inner = run.filter(isInner);
    return inner.length > 0 && !inner.some((at) => isStyledInner(was(at)));
  };
  const runs = listRuns(blocks).filter(
    (run) =>
      new Set(run.map(isNumbered)).size > 1 ||
      partsItsLook(run) ||
      isNewInParts(blocks, run, was) ||
      run.some((at) => isParagraphNew(blocks[at]!, was(at))) ||
      isApart(blocks, run, was, losesBetween),
  );
  const mixed = new Set(runs.flat().filter(takesNone));
  // A list style writes a line break after its list, which the space of the last item writes here.
  const wasPlain = (at: number) => was(at)?.list !== undefined && was(at)!.style === undefined;
  const last = new Set(runs.filter((run) => !run.some(wasPlain)).map((run) => run.at(-1)!));
  return blocks.map((block, at) =>
    mixed.has(at) ? { ...block, spaced: true, ...(last.has(at) ? { linesAfter: 1 } : {}) } : block,
  );
}

/**
 * The item a new list block joins: of the list items around it, with none but list items between,
 * the nearest before it that was there and is of its kind of list, else the nearest after it. One of
 * its own level comes first.
 */
export function joinedItem(
  blocks: TextBlock[],
  was: (at: number) => WrittenParagraph | undefined,
  at: number,
): WrittenParagraph | undefined {
  const { shape } = blocks[at]!;
  if (shape.kind !== 'list') {
    return undefined;
  }
  let ofOtherLevel: WrittenParagraph | undefined;
  for (const step of [-1, 1]) {
    for (let other = at + step; blocks[other]?.shape.kind === 'list'; other += step) {
      const item = was(other);
      if (item?.list?.ordered !== shape.ordered) {
        continue;
      }
      if (item.list.level === shape.level) {
        return item;
      }
      ofOtherLevel ??= item;
    }
  }
  return ofOtherLevel;
}

/** An item of a list in no style, whose space says what stands after it. */
const isSpacedItem = (paragraph: WrittenParagraph | undefined): paragraph is WrittenParagraph =>
  paragraph?.list !== undefined && paragraph.style === undefined;

/**
 * The paragraphs of some blocks, where new items after the last one of a list take over the space that
 * ends the list. That space is what stands after the list, and would part the items in the middle of it.
 *
 * @param blocks - The blocks.
 * @param written - The paragraphs that each block comes to.
 * @param was - The paragraph that each block came from, if any.
 */
export function listEndsMoved(
  blocks: readonly TextBlock[],
  written: readonly WrittenParagraph[][],
  was: (at: number) => WrittenParagraph | undefined,
): WrittenParagraph[][] {
  const moved = written.map((each) => [...each]);
  for (const run of listRuns(blocks)) {
    for (const [index, at] of run.slice(0, -1).entries()) {
      const added = run.slice(index + 1);
      const [item] = moved[at]!;
      const last = moved[added.at(-1)!]?.[0];
      const ends = was(at) !== undefined && added.every((each) => was(each) === undefined);
      if (!ends || blocks[at]!.loose || !isSpacedItem(item) || !isSpacedItem(last)) {
        continue;
      }
      if (item.spaceAfter) {
        moved[at] = [{ ...item, spaceAfter: 0 }];
        moved[added.at(-1)!] = [{ ...last, spaceAfter: item.spaceAfter }];
      }
    }
  }
  return moved;
}

/**
 * An item with the number that its list started at, which a compile that numbers each list from 1 doesn't
 * show. An item that goes on after another, or that came to be the first or stopped being it, has none.
 *
 * @param paragraph - The item, or any other paragraph, which stays.
 * @param at - The place of its block.
 * @param blocks - The blocks.
 * @param before - The paragraphs that the blocks came from.
 * @param pairs - The place in them that each block came from, if any.
 */
export function withStart(
  paragraph: WrittenParagraph,
  at: number,
  blocks: readonly TextBlock[],
  before: readonly WrittenParagraph[],
  pairs: ReadonlyMap<number, number>,
): WrittenParagraph {
  const { list } = paragraph;
  const place = pairs.get(at) ?? -1;
  const start = before[place]?.list?.start;
  const isFirst = blocks.findIndex(({ shape }) => shape.kind === 'list') === at;
  const wasFirst = before.findIndex((each) => each.list !== undefined) === place;
  const goesOn = blocks[at - 1]?.shape.kind === 'list';
  return list?.ordered && start !== undefined && !goesOn && isFirst === wasFirst
    ? { ...paragraph, list: { ...list, start } }
    : paragraph;
}
