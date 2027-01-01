/** The stretches of an item's paragraphs that the changes to its compiled text touch. */
import type { WrittenParagraph } from '../edit/paragraph-edits.ts';
import { plainText } from '../compare/text-compare.ts';
import { ofKind } from '../rtf/bound-marks.ts';
import type { BoundText } from '../rtf/bound-text.ts';
import { heldStyle } from '../markdown/held-styles.ts';
import type { CompiledChange } from './compiled-changes.ts';
import { empty } from './paragraph-joins.ts';
import type { StretchReads } from './stretch-reads.ts';
import type { CutSpaces } from './trailing-space-back.ts';

/** The compiled text a change replaces: the block that was there, or the empty place where a block came. */
export const replacedBlock = ({ was, at }: CompiledChange) => was ?? { start: at!, end: at! };

/**
 * A stretch of an item's paragraphs that changes, from `first` to before `last`, and the compiled
 * text that holds them, from `start` to `end`. A stretch of no paragraphs is a place where new
 * ones go.
 */
export interface Stretch {
  first: number;
  last: number;
  start: number;
  end: number;
  changes: CompiledChange[];
}

/** Whether two paragraphs are in one table. */
const inOneTable = (one: WrittenParagraph | undefined, other: WrittenParagraph | undefined) =>
  one?.cell !== undefined && one.cell.table === other?.cell?.table;

/** Whether a paragraph is a block that a list item holds. */
const isHeldBlock = ({ style }: WrittenParagraph): boolean => heldStyle(style) !== undefined;

/** Text that stands in a list item: with the mark of an item, or further in. */
const IN_ITEM = /^(?: |[-+*] |\d+[.)] )/;

/**
 * Which paragraphs are in a list: its items, the blocks that they hold, and the raw markup that stands
 * in one. A run of raw markup is in a list by its first line.
 */
function inLists(
  shown: readonly WrittenParagraph[],
  isRaw: (paragraph: WrittenParagraph) => boolean,
): boolean[] {
  const found: boolean[] = [];
  let run: boolean | undefined;
  for (const paragraph of shown) {
    if (!isRaw(paragraph)) {
      run = undefined;
      found.push(paragraph.list !== undefined || isHeldBlock(paragraph));
      continue;
    }
    run ??= IN_ITEM.test(plainText(paragraph.text));
    found.push(run);
  }
  return found;
}

/**
 * The paragraphs of the list that some paragraphs are in or beside, from the first to before the last,
 * where an item holds a block or the change brings one in. Markdown reads such a block by the item
 * above it alone. None where the list holds words alone.
 */
function listAround(
  shown: readonly WrittenParagraph[],
  { first, last }: Pick<Stretch, 'first' | 'last'>,
  bringsHeld: boolean,
  inList: readonly boolean[],
): Pick<Stretch, 'first' | 'last'> | undefined {
  let from = first;
  let to = last;
  while (inList[from - 1] || (from > 1 && empty(shown[from - 1]!) && inList[from - 2])) {
    from -= 1;
  }
  while (inList[to] || (to + 1 < shown.length && empty(shown[to]!) && inList[to + 1])) {
    to += 1;
  }
  const isHeld = bringsHeld || shown.slice(from, to).some(isHeldBlock);
  return isHeld && inList.slice(from, to).includes(true) ? { first: from, last: to } : undefined;
}

/** An empty line, which parts two blocks. */
const EMPTY_LINE = '\n\n';

/**
 * Where a list ends in the compile, with the text that the style of a block in an item writes after its
 * last paragraph.
 */
function listEnd(text: string, end: number, last: WrittenParagraph): number {
  const words = text.trimEnd();
  return isHeldBlock(last)
    ? `${words}${EMPTY_LINE}`.indexOf(EMPTY_LINE, Math.min(end, words.length))
    : end;
}

/**
 * The stretches of an item's paragraphs that its changes touch, each changed place once. A block
 * that went takes in the empty paragraphs beside it, which go with it. A block that came after a
 * last line whose spaces the compile `cut` takes in that line, which is then no longer the last. A change
 * in a list whose items hold blocks takes in the whole list, but one of raw markup alone doesn't.
 */
export function stretchesOf(
  marked: BoundText,
  item: string,
  shownAt: Map<number, number>,
  shown: WrittenParagraph[],
  changes: CompiledChange[],
  cut: CutSpaces | undefined,
  { bringsHeld, isRaw, staysRaw }: StretchReads,
): Stretch[] {
  const marks = marked.marks
    .filter(ofKind('source'))
    .filter((mark) => mark.item === item && shownAt.has(mark.paragraph));
  const at = (mark: (typeof marks)[number]) => shownAt.get(mark.paragraph)!;
  const inList = inLists(shown, isRaw);
  /** A stretch, or the whole list that it is in where an item of that list holds a block. */
  const withList = (stretch: Stretch): Stretch => {
    if (staysRaw(shown.slice(stretch.first, stretch.last), stretch.changes)) {
      return stretch;
    }
    const around = listAround(shown, stretch, stretch.changes.some(bringsHeld), inList);
    if (around === undefined) {
      return stretch;
    }
    const held = marks.filter((mark) => around.first <= at(mark) && at(mark) < around.last);
    const start = Math.min(stretch.start, ...held.map((mark) => mark.start));
    const end = Math.max(stretch.end, ...held.map((mark) => mark.end));
    return {
      ...stretch,
      ...around,
      start,
      end: listEnd(marked.text, end, shown[around.last - 1]!),
    };
  };
  const touchedBy = (change: CompiledChange): Stretch => {
    const { start, end } = replacedBlock(change);
    const touched = marks.filter((mark) =>
      change.was
        ? mark.start < end && start < mark.end
        : at(mark) === cut?.line && mark.end <= start,
    );
    if (touched.length === 0) {
      const next = marks.filter((mark) => mark.start >= start).map(at);
      const first = next.length > 0 ? Math.min(...next) : shownAt.size;
      return { first, last: first, start, end, changes: [change] };
    }
    let first = Math.min(...touched.map(at));
    let last = Math.max(...touched.map(at)) + 1;
    if (change.now === undefined) {
      first -= first > 0 && empty(shown[first - 1]!) ? 1 : 0;
      last += last < shown.length && empty(shown[last]!) ? 1 : 0;
    }
    // An empty cell has no text in the compile, so no mark says that the change touches it.
    while (inOneTable(shown[first - 1], shown[first])) {
      first -= 1;
    }
    while (inOneTable(shown[last - 1], shown[last])) {
      last += 1;
    }
    const held = marks.filter((mark) => first <= at(mark) && at(mark) < last);
    return {
      first,
      last,
      start: Math.min(start, ...held.map((mark) => mark.start)),
      end: Math.max(end, ...held.map((mark) => mark.end)),
      changes: [change],
    };
  };
  const stretches = changes.map((change) => withList(touchedBy(change)));
  const joined: Stretch[] = [];
  for (const stretch of stretches.toSorted((a, b) => a.start - b.start)) {
    const last = joined.at(-1);
    if (last !== undefined && stretch.start <= last.end) {
      last.first = Math.min(last.first, stretch.first);
      last.last = Math.max(last.last, stretch.last);
      last.end = Math.max(last.end, stretch.end);
      last.changes.push(...stretch.changes);
    } else {
      joined.push({ ...stretch, changes: [...stretch.changes] });
    }
  }
  return joined;
}
